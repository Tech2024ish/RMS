from django.test import TestCase, override_settings
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.restaurants.models import Restaurant, RestaurantMembership

URL = "/api/v1/restaurants/workspaces/"


def bearer(user):
    return {"HTTP_AUTHORIZATION": f"Bearer {RefreshToken.for_user(user).access_token}"}


class WorkspaceRestaurantsTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.manager = User.objects.create_user("manager@example.com", "Secure-password-123")
        self.staff = User.objects.create_user("staff@example.com", "Secure-password-123")
        self.outsider = User.objects.create_user("outsider@example.com", "Secure-password-123")
        self.cafe = Restaurant.objects.create(owner=self.owner, name="Cafe")
        self.bistro = Restaurant.objects.create(owner=self.owner, name="Bistro")
        self.other = Restaurant.objects.create(owner=self.outsider, name="Other")
        RestaurantMembership.objects.create(
            restaurant=self.cafe, user=self.manager, role=RestaurantMembership.Role.MANAGER
        )
        RestaurantMembership.objects.create(
            restaurant=self.cafe, user=self.staff, role=RestaurantMembership.Role.STAFF
        )
        RestaurantMembership.objects.create(
            restaurant=self.other, user=self.staff, role=RestaurantMembership.Role.MANAGER
        )

    def roles(self, user):
        response = self.client.get(URL, **bearer(user))
        self.assertEqual(response.status_code, 200)
        return {row["name"]: row["role"] for row in response.json()["results"]}

    def test_owner_sees_owned_restaurants_as_owner(self):
        self.assertEqual(self.roles(self.owner), {"Bistro": "owner", "Cafe": "owner"})

    def test_members_see_each_restaurant_with_their_own_role(self):
        self.assertEqual(self.roles(self.manager), {"Cafe": "manager"})
        self.assertEqual(self.roles(self.staff), {"Cafe": "staff", "Other": "manager"})

    def test_user_without_restaurants_gets_empty_list(self):
        User.objects.create_user("new@example.com", "Secure-password-123")
        self.assertEqual(self.roles(User.objects.get(email="new@example.com")), {})

    def test_requires_authentication(self):
        self.assertEqual(self.client.get(URL).status_code, 401)

    def test_is_read_only(self):
        response = self.client.post(URL, {"name": "X"}, **bearer(self.owner))
        self.assertEqual(response.status_code, 405)

    def test_member_listing_does_not_grant_owner_crud(self):
        # Managers find the restaurant in their workspace list but still cannot edit it.
        response = self.client.patch(
            f"/api/v1/restaurants/{self.cafe.id}/",
            {"name": "Hijacked"},
            content_type="application/json",
            **bearer(self.manager),
        )
        self.assertEqual(response.status_code, 404)
        self.cafe.refresh_from_db()
        self.assertEqual(self.cafe.name, "Cafe")


@override_settings(CORS_ALLOWED_ORIGINS=["http://localhost:5173"])
class CorsTests(TestCase):
    def test_allowed_origin_receives_cors_headers(self):
        response = self.client.options(
            URL,
            HTTP_ORIGIN="http://localhost:5173",
            HTTP_ACCESS_CONTROL_REQUEST_METHOD="GET",
        )
        self.assertEqual(response["Access-Control-Allow-Origin"], "http://localhost:5173")
        self.assertNotIn("Access-Control-Allow-Credentials", response)

    def test_unlisted_origin_receives_no_cors_headers(self):
        response = self.client.options(
            URL,
            HTTP_ORIGIN="https://evil.example",
            HTTP_ACCESS_CONTROL_REQUEST_METHOD="GET",
        )
        self.assertNotIn("Access-Control-Allow-Origin", response)
