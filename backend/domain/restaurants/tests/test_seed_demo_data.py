from decimal import Decimal
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db.models import Sum
from django.test import TestCase

from domain.inventory.models import InventoryMovement
from domain.menu.models import MenuItem, MenuItemPhoto
from domain.menu.photos import set_item_photo
from domain.restaurants.management.commands.seed_demo_data import placeholder_photo
from domain.restaurants.models import Restaurant

COMMAND = "domain.restaurants.management.commands.seed_demo_data"


def seed(*args):
    out = StringIO()
    call_command("seed_demo_data", *args, stdout=out)
    return out.getvalue()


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
                category__restaurant=grill, name="Brochette y'Ihene", price=Decimal("5500")
            ).exists()
        )
        goat_stock = InventoryMovement.objects.filter(
            item__restaurant=grill, item__name="Goat meat"
        ).aggregate(total=Sum("quantity_delta"))["total"]
        self.assertEqual(goat_stock, Decimal("20"))

    def test_running_twice_adds_nothing_and_keeps_edits(self):
        seed("--password", "seed-pass-123")
        item = MenuItem.objects.get(name="Brochette y'Ihene")
        item.price = Decimal("6000")
        item.save()
        counts = (MenuItem.objects.count(), InventoryMovement.objects.count())

        seed()

        self.assertEqual((MenuItem.objects.count(), InventoryMovement.objects.count()), counts)
        item.refresh_from_db()
        self.assertEqual(item.price, Decimal("6000"))

        seed("--reset-menus")
        item.refresh_from_db()
        self.assertEqual(item.price, Decimal("5500"))

    def test_resetting_menus_also_resets_the_currency(self):
        seed("--password", "seed-pass-123")
        self.assertEqual(set(Restaurant.objects.values_list("currency", flat=True)), {"RWF"})
        Restaurant.objects.update(currency="USD")

        seed()
        self.assertEqual(set(Restaurant.objects.values_list("currency", flat=True)), {"USD"})

        seed("--reset-menus")
        self.assertEqual(set(Restaurant.objects.values_list("currency", flat=True)), {"RWF"})

    def test_if_empty_seeds_a_new_database_once(self):
        seed("--if-empty", "--password", "seed-pass-123")
        self.assertEqual(Restaurant.objects.count(), 3)

        # Later starts change nothing: a renamed restaurant is not created again.
        Restaurant.objects.filter(name="Lake Kivu Coffee Corner").update(name="Renamed")
        out = seed("--if-empty", "--password", "seed-pass-123")
        self.assertIn("already has data", out)
        self.assertEqual(Restaurant.objects.count(), 3)

    def test_if_empty_leaves_a_database_with_only_an_account_alone(self):
        get_user_model().objects.create_user(email="me@example.com", password="x")
        self.assertIn("already has data", seed("--if-empty", "--password", "seed-pass-123"))
        self.assertFalse(Restaurant.objects.exists())

    def test_if_empty_without_a_password_is_skipped(self):
        self.assertIn("RMS_DEMO_PASSWORD", seed("--if-empty", "--password", ""))
        self.assertFalse(get_user_model().objects.exists())

    def test_if_empty_is_skipped_in_production(self):
        with patch(f"{COMMAND}.production_reasons", return_value=["production"]):
            out = seed("--if-empty", "--password", "seed-pass-123")
        self.assertIn("production", out)
        self.assertFalse(get_user_model().objects.exists())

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

    def test_dishes_get_placeholder_photos_but_uploaded_photos_are_kept(self):
        seed("--password", "seed-pass-123", "--no-photos")
        self.assertFalse(MenuItemPhoto.objects.exists())

        uploaded = MenuItem.objects.get(name="Sambusa Trio")
        set_item_photo(item=uploaded, upload=placeholder_photo("Uploaded", "Mine"))
        uploaded_bytes = MenuItemPhoto.objects.get(item=uploaded).data

        seed()

        self.assertEqual(MenuItemPhoto.objects.count(), MenuItem.objects.count())
        self.assertFalse(MenuItem.objects.filter(photo_updated_at__isnull=True).exists())
        self.assertEqual(
            bytes(MenuItemPhoto.objects.get(item=uploaded).data), bytes(uploaded_bytes)
        )
        photo = MenuItemPhoto.objects.get(item__name="Isombe")
        self.assertEqual((photo.content_type, photo.width, photo.height), ("image/jpeg", 800, 600))

        stamp = MenuItem.objects.get(name="Isombe").photo_updated_at
        seed()
        self.assertEqual(MenuItem.objects.get(name="Isombe").photo_updated_at, stamp)

        # --replace-photos redraws every seeded dish, the uploaded one included.
        seed("--replace-photos")
        self.assertNotEqual(MenuItem.objects.get(name="Isombe").photo_updated_at, stamp)
        self.assertNotEqual(
            bytes(MenuItemPhoto.objects.get(item=uploaded).data), bytes(uploaded_bytes)
        )

    def test_drinks_get_a_cup_and_food_a_fork_and_knife(self):
        from PIL import Image

        def centre_ink(category):
            # Count dark pixels inside the plate: the icon, which differs by category.
            image = Image.open(placeholder_photo("Any dish", category)).convert("L")
            plate = image.crop((300, 200, 500, 400))
            return sum(1 for value in plate.getdata() if value < 150)

        self.assertGreater(centre_ink("Mains"), 1000)
        self.assertGreater(centre_ink("Drinks"), 1000)
        self.assertNotEqual(centre_ink("Mains"), centre_ink("Drinks"))
        self.assertEqual(centre_ink("Coffee"), centre_ink("Drinks"))

    def test_dishes_are_linked_to_their_stock_and_show_its_photo(self):
        from domain.inventory.models import InventoryItem
        from domain.inventory.photos import set_inventory_photo

        seed("--password", "seed-pass-123")
        dish = MenuItem.objects.get(name="Brochette y'Inka")
        self.assertEqual([i.name for i in dish.ingredients.all()], ["Beef"])
        self.assertEqual(
            sorted(i.name for i in MenuItem.objects.get(name="Cappuccino").ingredients.all()),
            ["Coffee beans", "Milk"],
        )
        self.assertFalse(MenuItem.objects.get(name="Isombe").ingredients.exists())

        # Links the owner changed are kept.
        dish.ingredients.set(InventoryItem.objects.filter(name__in=["Beef", "Plantain"]))
        seed()
        self.assertEqual(sorted(i.name for i in dish.ingredients.all()), ["Beef", "Plantain"])

        # With a stock photo, --replace-photos drops the placeholder so the stock photo shows.
        beef = InventoryItem.objects.get(name="Beef")
        set_inventory_photo(
            item=beef, upload=placeholder_photo("Beef", "Stock"), actor=beef.restaurant.owner
        )
        seed("--replace-photos")
        dish.refresh_from_db()
        self.assertIsNone(dish.photo_updated_at)
        self.assertFalse(MenuItemPhoto.objects.filter(item=dish).exists())
        self.assertTrue(MenuItem.objects.get(name="Isombe").photo_updated_at)
