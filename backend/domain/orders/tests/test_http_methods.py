from decimal import Decimal

from django.test import TestCase
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.menu.models import MenuCategory, MenuItem
from domain.orders.models import Order, OrderItem
from domain.orders.services import create_order
from domain.restaurants.models import Restaurant


class OrderRouteMethodTests(TestCase):
    """Regression: inherited collection handlers crashed order detail/item routes with HTTP 500."""

    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Cafe")
        category = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        self.dish = MenuItem.objects.create(category=category, name="Soup", price=Decimal("5.00"))
        self.order = create_order(
            restaurant=self.restaurant,
            actor=self.owner,
            items=[{"menu_item_id": self.dish.pk, "quantity": 1}],
        )
        self.item = self.order.order_items.get()
        self.client.defaults["HTTP_AUTHORIZATION"] = (
            f"Bearer {RefreshToken.for_user(self.owner).access_token}"
        )
        base = f"/api/v1/restaurants/{self.restaurant.id}/orders/{self.order.id}/"
        self.detail_url = base
        self.items_url = f"{base}items/"
        self.item_url = f"{base}items/{self.item.id}/"

    def assert_not_allowed(self, url, methods, allow):
        payload = {"items": [{"menu_item_id": self.dish.pk, "quantity": 1}], "quantity": 2}
        for method in methods:
            with self.subTest(url=url, method=method):
                response = getattr(self.client, method)(
                    url, payload, content_type="application/json"
                )
                self.assertEqual(response.status_code, 405)
                self.assertEqual(response["Allow"], allow)

    def test_order_detail_rejects_post_and_put(self):
        self.assert_not_allowed(
            self.detail_url, ("post", "put"), "GET, PATCH, DELETE, HEAD, OPTIONS"
        )
        self.assertEqual(Order.objects.count(), 1)

    def test_order_items_collection_rejects_get_put_patch_and_delete(self):
        self.assert_not_allowed(self.items_url, ("get", "put", "patch", "delete"), "POST, OPTIONS")

    def test_order_item_detail_rejects_get_post_and_put(self):
        self.assert_not_allowed(self.item_url, ("get", "post", "put"), "PATCH, DELETE, OPTIONS")
        self.item.refresh_from_db()
        self.assertEqual(self.item.quantity, 1)
        self.assertEqual(OrderItem.objects.count(), 1)

    def test_supported_order_routes_still_work(self):
        self.assertEqual(self.client.get(self.detail_url).status_code, 200)
        self.assertEqual(
            self.client.post(
                self.items_url,
                {"menu_item_id": self.dish.pk, "quantity": 1},
                content_type="application/json",
            ).status_code,
            201,
        )
        self.assertEqual(
            self.client.patch(
                self.item_url, {"quantity": 3}, content_type="application/json"
            ).status_code,
            200,
        )
        self.assertEqual(self.client.delete(self.item_url).status_code, 204)
        self.assertEqual(self.client.delete(self.detail_url).status_code, 204)
