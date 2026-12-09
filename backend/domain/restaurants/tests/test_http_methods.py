from django.test import TestCase
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.restaurants.models import Restaurant, RestaurantTable


class RestaurantTableDetailMethodTests(TestCase):
    """Regression: POST to a table detail route crashed with HTTP 500 (inherited handler)."""

    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Cafe")
        self.table = RestaurantTable.objects.create(
            restaurant=self.restaurant, table_number=1, capacity=4
        )
        self.client.defaults["HTTP_AUTHORIZATION"] = (
            f"Bearer {RefreshToken.for_user(self.owner).access_token}"
        )
        self.url = f"/api/v1/restaurants/{self.restaurant.id}/tables/{self.table.id}/"

    def test_unsupported_methods_return_405_with_allow_header(self):
        for method in ("post", "put"):
            with self.subTest(method=method):
                response = getattr(self.client, method)(
                    self.url, {"table_number": 9, "capacity": 2}, content_type="application/json"
                )
                self.assertEqual(response.status_code, 405)
                self.assertEqual(response["Allow"], "GET, PATCH, DELETE, HEAD, OPTIONS")
        self.assertEqual(RestaurantTable.objects.count(), 1)

    def test_supported_detail_methods_still_work(self):
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.assertEqual(self.client.head(self.url).status_code, 200)
        self.assertEqual(
            self.client.patch(
                self.url, {"capacity": 6}, content_type="application/json"
            ).status_code,
            200,
        )
        self.assertEqual(self.client.delete(self.url).status_code, 204)

    def test_unsupported_method_is_not_revealed_to_anonymous_clients(self):
        self.client.defaults.pop("HTTP_AUTHORIZATION")
        self.assertEqual(self.client.post(self.url, {}).status_code, 401)
