from django.test import TestCase
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.restaurants.models import Restaurant


class RestaurantAPITests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.other = User.objects.create_user("other@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Owner Cafe")

    def authenticate(self, user):
        self.client.defaults["HTTP_AUTHORIZATION"] = (
            f"Bearer {RefreshToken.for_user(user).access_token}"
        )

    def test_authenticated_owner_can_create_list_update_and_delete(self):
        self.authenticate(self.owner)
        created = self.client.post(
            "/api/v1/restaurants/", {"name": "New Cafe", "address": "1 Main St"}
        )
        self.assertEqual(created.status_code, 201)
        self.assertEqual(self.client.get("/api/v1/restaurants/").json()["count"], 2)
        detail = f"/api/v1/restaurants/{self.restaurant.id}/"
        self.assertEqual(self.client.get(detail).status_code, 200)
        self.assertEqual(
            self.client.patch(
                detail, {"name": "Updated Cafe"}, content_type="application/json"
            ).status_code,
            200,
        )
        # The edit is in the audit log, so this restaurant is deactivated rather than deleted.
        self.assertEqual(self.client.delete(detail).status_code, 409)
        fresh = f"/api/v1/restaurants/{created.json()['id']}/"
        self.assertEqual(self.client.delete(fresh).status_code, 204)

    def test_unauthenticated_cannot_manage_restaurants(self):
        self.assertEqual(
            self.client.post("/api/v1/restaurants/", {"name": "Nope"}).status_code, 401
        )

    def test_other_user_cannot_access_or_modify_owner_restaurant(self):
        self.authenticate(self.other)
        detail = f"/api/v1/restaurants/{self.restaurant.id}/"
        self.assertEqual(self.client.get(detail).status_code, 404)
        self.assertEqual(
            self.client.patch(
                detail, {"name": "Hijack"}, content_type="application/json"
            ).status_code,
            404,
        )
        self.assertEqual(self.client.delete(detail).status_code, 404)

    def test_invalid_restaurant_is_rejected(self):
        self.authenticate(self.owner)
        self.assertEqual(self.client.post("/api/v1/restaurants/", {"name": ""}).status_code, 400)
