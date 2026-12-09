from django.db import IntegrityError
from django.test import TestCase
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.restaurants.models import Restaurant, RestaurantMembership


class RestaurantMembershipModelTests(TestCase):
    def test_membership_role_and_uniqueness(self):
        owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        user = User.objects.create_user("member@example.com", "Secure-password-123")
        restaurant = Restaurant.objects.create(owner=owner, name="Cafe")
        membership = RestaurantMembership.objects.create(
            restaurant=restaurant, user=user, role=RestaurantMembership.Role.MANAGER
        )
        self.assertEqual(str(membership), "member@example.com at Cafe (manager)")
        with self.assertRaises(IntegrityError):
            RestaurantMembership.objects.create(
                restaurant=restaurant, user=user, role=RestaurantMembership.Role.STAFF
            )


class RestaurantMembershipAPITests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.manager = User.objects.create_user("manager@example.com", "Secure-password-123")
        self.staff = User.objects.create_user("staff@example.com", "Secure-password-123")
        self.outsider = User.objects.create_user("outsider@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Cafe A")
        self.other_restaurant = Restaurant.objects.create(owner=self.outsider, name="Cafe B")
        self.manager_member = RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=self.manager, role=RestaurantMembership.Role.MANAGER
        )
        self.staff_member = RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=self.staff, role=RestaurantMembership.Role.STAFF
        )

    def authenticate(self, user):
        self.client.defaults["HTTP_AUTHORIZATION"] = (
            f"Bearer {RefreshToken.for_user(user).access_token}"
        )

    def members_url(self, restaurant=None):
        return f"/api/v1/restaurants/{(restaurant or self.restaurant).id}/members/"

    def detail_url(self, member=None, restaurant=None):
        return f"{self.members_url(restaurant)}{(member or self.staff_member).id}/"

    def test_owner_can_list_add_update_and_remove_member(self):
        self.authenticate(self.owner)
        listed = self.client.get(self.members_url())
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(len(listed.json()), 2)
        created = self.client.post(
            self.members_url(), {"user_id": self.outsider.id, "role": "staff"}
        )
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.json()["email"], "outsider@example.com")
        self.assertNotIn("password", created.json())
        member_url = self.detail_url(
            member=RestaurantMembership.objects.get(restaurant=self.restaurant, user=self.outsider)
        )
        self.assertEqual(
            self.client.patch(
                member_url, {"role": "manager"}, content_type="application/json"
            ).status_code,
            200,
        )
        self.assertEqual(self.client.delete(member_url).status_code, 204)

    def test_membership_validation_rejects_duplicates_missing_users_owner_and_owner_role(self):
        self.authenticate(self.owner)
        self.assertEqual(
            self.client.post(
                self.members_url(), {"user_id": self.manager.id, "role": "staff"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(self.members_url(), {"user_id": 99999, "role": "staff"}).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                self.members_url(), {"user_id": self.owner.id, "role": "staff"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                self.members_url(), {"user_id": self.outsider.id, "role": "owner"}
            ).status_code,
            400,
        )

    def test_manager_can_view_but_cannot_change_membership(self):
        self.authenticate(self.manager)
        self.assertEqual(self.client.get(self.members_url()).status_code, 200)
        self.assertEqual(
            self.client.post(
                self.members_url(), {"user_id": self.outsider.id, "role": "staff"}
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.patch(
                self.detail_url(), {"role": "manager"}, content_type="application/json"
            ).status_code,
            404,
        )
        self.assertEqual(self.client.delete(self.detail_url()).status_code, 404)

    def test_staff_unauthenticated_and_cross_restaurant_access_are_rejected(self):
        self.authenticate(self.staff)
        self.assertEqual(self.client.get(self.members_url()).status_code, 404)
        self.assertEqual(
            self.client.post(
                self.members_url(), {"user_id": self.outsider.id, "role": "staff"}
            ).status_code,
            404,
        )
        self.authenticate(self.owner)
        self.assertEqual(self.client.get(self.members_url(self.other_restaurant)).status_code, 404)
        self.assertEqual(
            self.client.patch(
                self.detail_url(restaurant=self.other_restaurant),
                {"role": "staff"},
                content_type="application/json",
            ).status_code,
            404,
        )
        self.client.defaults.pop("HTTP_AUTHORIZATION")
        self.assertEqual(self.client.get(self.members_url()).status_code, 401)


class AddMemberByEmailTests(TestCase):
    """Owners may identify a new member by the email of an existing account."""

    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.manager = User.objects.create_user("manager@example.com", "Secure-password-123")
        self.newcomer = User.objects.create_user("New.Cook@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Cafe A")
        RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=self.manager, role=RestaurantMembership.Role.MANAGER
        )
        self.url = f"/api/v1/restaurants/{self.restaurant.id}/members/"

    def post(self, user, data):
        token = RefreshToken.for_user(user).access_token
        return self.client.post(self.url, data, HTTP_AUTHORIZATION=f"Bearer {token}")

    def test_owner_adds_existing_account_by_email_case_insensitively(self):
        response = self.post(self.owner, {"email": "new.cook@EXAMPLE.com", "role": "staff"})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["user_id"], self.newcomer.id)

    def test_unknown_email_and_missing_identity_are_field_errors(self):
        unknown = self.post(self.owner, {"email": "ghost@example.com", "role": "staff"})
        self.assertEqual(unknown.status_code, 400)
        self.assertIn("email", unknown.json())
        missing = self.post(self.owner, {"role": "staff"})
        self.assertEqual(missing.status_code, 400)
        self.assertIn("user_id", missing.json())

    def test_existing_member_and_owner_emails_are_rejected(self):
        for email in ("manager@example.com", "owner@example.com"):
            with self.subTest(email=email):
                response = self.post(self.owner, {"email": email, "role": "staff"})
                self.assertEqual(response.status_code, 400)
                self.assertIn("email", response.json())

    def test_manager_cannot_add_members_by_email(self):
        response = self.post(self.manager, {"email": "new.cook@example.com", "role": "staff"})
        self.assertEqual(response.status_code, 404)
        self.assertFalse(RestaurantMembership.objects.filter(user=self.newcomer).exists())
