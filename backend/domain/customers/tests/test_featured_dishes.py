from decimal import Decimal

from django.test import TestCase

from domain.identity.models import User
from domain.inventory.models import InventoryItem, InventoryMovement
from domain.menu.models import MenuCategory, MenuItem
from domain.orders.services import cancel_order, create_order
from domain.restaurants.models import Restaurant

URL = "/api/v1/public/dishes/featured/"


class FeaturedDishesTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.garden = self.restaurant("Garden")
        self.grill = self.restaurant("Grill")
        self.mains = MenuCategory.objects.create(restaurant=self.garden, name="Mains")
        self.grill_mains = MenuCategory.objects.create(restaurant=self.grill, name="Mains")

    def restaurant(self, name, review_state=Restaurant.ReviewState.APPROVED):
        return Restaurant.objects.create(owner=self.owner, name=name, review_state=review_state)

    def dish(self, name, category=None, **extra):
        return MenuItem.objects.create(
            category=category or self.mains, name=name, price=Decimal("9.00"), **extra
        )

    def order(self, dish, quantity, restaurant=None):
        return create_order(
            restaurant=restaurant or self.garden,
            actor=self.owner,
            items=[{"menu_item_id": dish.pk, "quantity": quantity}],
        )

    def names(self, **params):
        response = self.client.get(URL, params)
        self.assertEqual(response.status_code, 200)
        return [d["name"] for d in response.json()]

    def test_most_ordered_dishes_come_first_with_their_restaurant(self):
        isombe = self.dish("Isombe")
        brochette = self.dish("Brochette", self.grill_mains)
        self.order(isombe, 1)
        self.order(brochette, 3, self.grill)

        response = self.client.get(URL)
        dishes = response.json()
        self.assertEqual([d["name"] for d in dishes], ["Brochette", "Isombe"])
        self.assertEqual(dishes[0]["restaurant_id"], self.grill.pk)
        self.assertEqual(dishes[0]["restaurant_name"], "Grill")
        self.assertEqual(dishes[0]["currency"], self.grill.currency)
        self.assertTrue(dishes[0]["is_available"])

    def test_cancelled_orders_do_not_count(self):
        isombe = self.dish("Isombe")
        sambaza = self.dish("Sambaza")
        self.order(isombe, 1)
        cancelled = self.order(sambaza, 5)
        cancel_order(restaurant=self.garden, order_id=cancelled.pk, actor=self.owner)
        self.assertEqual(self.names(), ["Isombe", "Sambaza"])

    def test_dishes_guests_cannot_order_are_left_out(self):
        self.dish("Isombe")
        self.dish("Sold out", is_available=False)
        self.dish("Hidden by admin", hidden_by_admin_at="2026-12-01T10:00:00Z")
        closed = MenuCategory.objects.create(restaurant=self.garden, name="Old", is_active=False)
        self.dish("Inactive category", closed)
        pending = self.restaurant("Pending", review_state=Restaurant.ReviewState.PENDING_REVIEW)
        self.dish("Pending restaurant", MenuCategory.objects.create(restaurant=pending, name="M"))
        # A linked stock item with nothing on hand makes the dish sold out.
        no_beef = self.dish("No beef")
        no_beef.ingredients.add(
            InventoryItem.objects.create(restaurant=self.garden, name="Beef", unit="kg")
        )
        self.assertEqual(self.names(), ["Isombe"])

    def test_spreads_across_restaurants_before_repeating_one(self):
        for name in ("A", "B", "C"):
            self.order(self.dish(name), 5)
        self.order(self.dish("Brochette", self.grill_mains), 1, self.grill)
        # Two per restaurant first, then the rest fills the room left.
        self.assertEqual(self.names(), ["A", "B", "Brochette", "C"])
        self.assertEqual(self.names(limit=3), ["A", "B", "Brochette"])

    def test_limit_is_clamped(self):
        for i in range(3):
            restaurant = self.restaurant(f"R{i}")
            self.dish(f"Dish {i}", MenuCategory.objects.create(restaurant=restaurant, name="M"))
        self.assertEqual(len(self.names(limit=1)), 1)
        self.assertEqual(len(self.names(limit="abc")), 3)
        self.assertEqual(len(self.names(limit=0)), 1)

    def test_stock_on_hand_keeps_a_linked_dish(self):
        beef = InventoryItem.objects.create(restaurant=self.garden, name="Beef", unit="kg")
        InventoryMovement.objects.create(
            item=beef,
            movement_type=InventoryMovement.Type.ADJUSTMENT,
            quantity_delta=Decimal("4"),
            recorded_by=self.owner,
        )
        dish = self.dish("Brochette")
        dish.ingredients.add(beef)
        self.assertEqual(self.names(), ["Brochette"])
