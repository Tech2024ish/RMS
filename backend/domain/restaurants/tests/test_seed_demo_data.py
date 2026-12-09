from decimal import Decimal
from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db.models import Sum
from django.test import TestCase

from domain.inventory.models import InventoryMovement
from domain.menu.models import MenuItem
from domain.restaurants.models import Restaurant


def seed(*args):
    call_command("seed_demo_data", *args, stdout=StringIO())


class SeedDemoDataTests(TestCase):
    def test_seeds_listed_restaurants_with_menus_and_stock(self):
        seed("--password", "seed-pass-123")

        owner = get_user_model().objects.get(email="owner@rms.demo")
        self.assertTrue(owner.check_password("seed-pass-123"))
        self.assertIsNotNone(owner.email_verified_at)
        restaurants = Restaurant.objects.filter(owner=owner)
        self.assertEqual(restaurants.count(), 3)
        self.assertTrue(all(r.review_state == Restaurant.ReviewState.APPROVED for r in restaurants))
        grill = restaurants.get(name="Kigali Heights Grill")
        self.assertEqual(grill.tables.count(), 8)
        self.assertEqual(grill.opening_hours.count(), 7)
        self.assertEqual(grill.memberships.count(), 2)
        self.assertTrue(
            MenuItem.objects.filter(
                category__restaurant=grill, name="Brochette y'Ihene", price=Decimal("12.00")
            ).exists()
        )
        goat_stock = InventoryMovement.objects.filter(
            item__restaurant=grill, item__name="Goat meat"
        ).aggregate(total=Sum("quantity_delta"))["total"]
        self.assertEqual(goat_stock, Decimal("20"))

    def test_running_twice_adds_nothing_and_keeps_edits(self):
        seed("--password", "seed-pass-123")
        item = MenuItem.objects.get(name="Brochette y'Ihene")
        item.price = Decimal("13.00")
        item.save()
        counts = (MenuItem.objects.count(), InventoryMovement.objects.count())

        seed()

        self.assertEqual((MenuItem.objects.count(), InventoryMovement.objects.count()), counts)
        item.refresh_from_db()
        self.assertEqual(item.price, Decimal("13.00"))

        seed("--reset-menus")
        item.refresh_from_db()
        self.assertEqual(item.price, Decimal("12.00"))

    def test_can_attach_restaurants_to_an_existing_account(self):
        me = get_user_model().objects.create_user(email="me@example.com", password="x")

        seed("--owner-email", "me@example.com", "--no-team")

        self.assertEqual(Restaurant.objects.filter(owner=me).count(), 3)
        self.assertFalse(get_user_model().objects.filter(email="owner@rms.demo").exists())

    def test_new_accounts_need_a_password(self):
        with self.assertRaises(CommandError):
            seed("--password", "")

    def test_a_restaurant_handed_to_another_owner_is_not_created_again(self):
        seed("--password", "seed-pass-123")
        new_owner = get_user_model().objects.create_user(email="new@example.com", password="x")
        Restaurant.objects.filter(name="Kigali Heights Grill").update(owner=new_owner)

        seed()

        self.assertEqual(Restaurant.objects.filter(name="Kigali Heights Grill").count(), 1)
        self.assertEqual(Restaurant.objects.get(name="Kigali Heights Grill").owner, new_owner)
