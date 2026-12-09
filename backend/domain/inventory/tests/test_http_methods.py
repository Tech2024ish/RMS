from decimal import Decimal
from unittest.mock import patch

from django.test import TestCase
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.inventory.models import InventoryItem, InventoryMovement
from domain.inventory.serializers import InventoryItemSerializer
from domain.restaurants.models import Restaurant


class InventoryApiTestCase(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Cafe")
        self.item = InventoryItem.objects.create(
            restaurant=self.restaurant, name="Flour", unit=InventoryItem.Unit.KILOGRAM
        )
        self.client.defaults["HTTP_AUTHORIZATION"] = (
            f"Bearer {RefreshToken.for_user(self.owner).access_token}"
        )
        self.url = f"/api/v1/restaurants/{self.restaurant.id}/inventory/items/{self.item.id}/"


class InventoryItemDetailMethodTests(InventoryApiTestCase):
    """Regression: POST to an inventory item detail route crashed with HTTP 500."""

    def test_unsupported_methods_return_405(self):
        for method in ("post", "put", "delete"):
            with self.subTest(method=method):
                response = getattr(self.client, method)(
                    self.url, {"name": "Sugar", "unit": "kg"}, content_type="application/json"
                )
                self.assertEqual(response.status_code, 405)
                self.assertEqual(response["Allow"], "GET, PATCH, HEAD, OPTIONS")
        self.assertEqual(InventoryItem.objects.count(), 1)

    def test_supported_detail_methods_still_work(self):
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.assertEqual(
            self.client.patch(
                self.url, {"name": "Bread flour"}, content_type="application/json"
            ).status_code,
            200,
        )


class InventoryModelGuardApiTests(InventoryApiTestCase):
    """Model save() guards are a backstop; when they fire, the API must answer 400, not 500."""

    def test_model_unit_lock_returns_400_when_serializer_check_is_bypassed(self):
        InventoryMovement.objects.create(
            item=self.item,
            movement_type=InventoryMovement.Type.RECEIPT,
            quantity_delta=Decimal("5.000"),
            recorded_by=self.owner,
        )
        # Simulates a movement landing between serializer validation and the locked save.
        with patch.object(InventoryItemSerializer, "validate_unit", lambda self, value: value):
            response = self.client.patch(self.url, {"unit": "g"}, content_type="application/json")

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), ["The measurement unit cannot change after stock movements exist."]
        )
        self.item.refresh_from_db()
        self.assertEqual(self.item.unit, InventoryItem.Unit.KILOGRAM)
