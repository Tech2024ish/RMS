from decimal import Decimal

from django.test import TestCase
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.inventory.models import InventoryItem, InventoryMovement
from domain.menu.models import MenuCategory, MenuItem, MenuItemIngredient
from domain.orders.services import create_order, transition_order
from domain.restaurants.models import Restaurant


class StockTrackingTests(TestCase):
    """Amounts per serving, tracking a bought-in product, and stock used by completed orders."""

    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(
            owner=self.owner, name="Garden", review_state=Restaurant.ReviewState.APPROVED
        )
        self.drinks = MenuCategory.objects.create(restaurant=self.restaurant, name="Drinks")
        self.mains = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        self.juice = MenuItem.objects.create(
            category=self.drinks, name="Inyange Passion Juice", price=Decimal("2.00")
        )
        self.brochette = MenuItem.objects.create(
            category=self.mains, name="Brochette", price=Decimal("11.00")
        )
        self.beef = self.stock("Beef", "kg", "5")
        self.client.defaults["HTTP_AUTHORIZATION"] = (
            f"Bearer {RefreshToken.for_user(self.owner).access_token}"
        )

    def stock(self, name, unit, quantity):
        item = InventoryItem.objects.create(restaurant=self.restaurant, name=name, unit=unit)
        InventoryMovement.objects.create(
            item=item,
            movement_type=InventoryMovement.Type.RECEIPT,
            quantity_delta=Decimal(quantity),
            recorded_by=self.owner,
        )
        return item

    def balance(self, item):
        return sum(m.quantity_delta for m in item.movements.all())

    def complete(self, *lines):
        order = create_order(
            restaurant=self.restaurant,
            actor=self.owner,
            items=[{"menu_item_id": dish.pk, "quantity": qty} for dish, qty in lines],
        )
        for status in ("confirmed", "preparing", "ready", "served", "completed"):
            transition_order(
                restaurant=self.restaurant,
                order_id=order.pk,
                target_status=status,
                actor=self.owner,
            )
        return order

    # ---- amounts per serving

    def test_owner_sets_the_amount_one_serving_uses(self):
        response = self.client.patch(
            f"/api/v1/menu/items/{self.brochette.pk}/",
            {"ingredient_amounts": [{"id": self.beef.pk, "quantity": "0.25"}]},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["ingredients"], [self.beef.pk])
        self.assertEqual(
            response.json()["ingredient_amounts"], [{"id": self.beef.pk, "quantity": "0.250"}]
        )

    def test_sending_only_ids_keeps_existing_amounts(self):
        MenuItemIngredient.objects.create(
            menu_item=self.brochette, inventory_item=self.beef, quantity=Decimal("0.2")
        )
        onion = self.stock("Onion", "kg", "2")
        response = self.client.patch(
            f"/api/v1/menu/items/{self.brochette.pk}/",
            {"ingredients": [self.beef.pk, onion.pk]},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        amounts = {a["id"]: a["quantity"] for a in response.json()["ingredient_amounts"]}
        self.assertEqual(amounts, {self.beef.pk: "0.200", onion.pk: "1.000"})

    def test_amounts_must_be_positive_and_listed_once(self):
        url = f"/api/v1/menu/items/{self.brochette.pk}/"
        for amounts in (
            [{"id": self.beef.pk, "quantity": "0"}],
            [{"id": self.beef.pk}, {"id": self.beef.pk}],
        ):
            response = self.client.patch(
                url, {"ingredient_amounts": amounts}, content_type="application/json"
            )
            self.assertEqual(response.status_code, 400, amounts)

    # ---- track a bought-in product

    def test_track_in_stock_creates_a_linked_stock_item(self):
        response = self.client.post(
            f"/api/v1/menu/items/{self.juice.pk}/track-stock/",
            {"unit": "each", "quantity": "24", "reorder_level": "6"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        stock = InventoryItem.objects.get(restaurant=self.restaurant, name=self.juice.name)
        self.assertEqual((stock.unit, stock.reorder_level), ("each", Decimal("6")))
        self.assertEqual(self.balance(stock), Decimal("24"))
        self.assertEqual(
            response.json()["ingredient_amounts"], [{"id": stock.pk, "quantity": "1.000"}]
        )

    def test_track_in_stock_reuses_a_stock_item_of_the_same_name(self):
        existing = self.stock("Inyange Passion Juice", "each", "10")
        response = self.client.post(
            f"/api/v1/menu/items/{self.juice.pk}/track-stock/", {}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["ingredients"], [existing.pk])
        self.assertEqual(self.balance(existing), Decimal("10"))

    def test_only_the_owner_tracks_dishes(self):
        other = User.objects.create_user("other@example.com", "Secure-password-123")
        self.client.defaults["HTTP_AUTHORIZATION"] = (
            f"Bearer {RefreshToken.for_user(other).access_token}"
        )
        response = self.client.post(
            f"/api/v1/menu/items/{self.juice.pk}/track-stock/", {}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 404)
        self.assertFalse(InventoryItem.objects.filter(name=self.juice.name).exists())

    # ---- completed orders use stock

    def test_completing_an_order_uses_the_linked_stock(self):
        MenuItemIngredient.objects.create(
            menu_item=self.brochette, inventory_item=self.beef, quantity=Decimal("0.25")
        )
        order = self.complete((self.brochette, 3))
        self.assertEqual(self.balance(self.beef), Decimal("4.25"))
        movement = self.beef.movements.get(movement_type=InventoryMovement.Type.ISSUE)
        self.assertEqual(movement.reference, f"Order #{order.pk}")

    def test_stock_is_used_only_once_the_order_is_completed(self):
        MenuItemIngredient.objects.create(menu_item=self.brochette, inventory_item=self.beef)
        order = create_order(
            restaurant=self.restaurant,
            actor=self.owner,
            items=[{"menu_item_id": self.brochette.pk, "quantity": 1}],
        )
        for status in ("confirmed", "preparing", "ready", "served"):
            transition_order(
                restaurant=self.restaurant,
                order_id=order.pk,
                target_status=status,
                actor=self.owner,
            )
        self.assertEqual(self.balance(self.beef), Decimal("5"))

    def test_stock_never_goes_below_zero(self):
        MenuItemIngredient.objects.create(
            menu_item=self.brochette, inventory_item=self.beef, quantity=Decimal("2")
        )
        self.complete((self.brochette, 4))
        self.assertEqual(self.balance(self.beef), Decimal("0"))
        movement = self.beef.movements.get(movement_type=InventoryMovement.Type.ISSUE)
        self.assertIn("3 more was needed", movement.notes)

    def test_archived_stock_is_not_used(self):
        MenuItemIngredient.objects.create(menu_item=self.brochette, inventory_item=self.beef)
        order = create_order(
            restaurant=self.restaurant,
            actor=self.owner,
            items=[{"menu_item_id": self.brochette.pk, "quantity": 1}],
        )
        InventoryItem.objects.filter(pk=self.beef.pk).update(is_active=False)
        for status in ("confirmed", "preparing", "ready", "served", "completed"):
            transition_order(
                restaurant=self.restaurant,
                order_id=order.pk,
                target_status=status,
                actor=self.owner,
            )
        self.assertEqual(self.balance(self.beef), Decimal("5"))

    def test_untracked_dishes_complete_without_stock_changes(self):
        self.complete((self.juice, 2))
        self.assertEqual(InventoryMovement.objects.count(), 1)  # only the opening receipt
