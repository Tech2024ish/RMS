"""seed_demo_data and the approved demo photos in seed_photos/ (see its README)."""

import os
import subprocess
import sys
import tempfile
from io import BytesIO, StringIO
from pathlib import Path
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase
from PIL import Image

from domain.inventory.models import InventoryItem, InventoryItemPhoto
from domain.inventory.photos import set_inventory_photo
from domain.menu.models import MenuItem, MenuItemPhoto
from domain.menu.photos import photo_url_for, set_item_photo
from domain.restaurants.covers import image_url_for
from domain.restaurants.management.commands.seed_demo_data import (
    SEED_PHOTOS_DIR,
    placeholder_photo,
    production_reasons,
)
from domain.restaurants.models import Restaurant, RestaurantCover

RED, GREEN, BLUE, YELLOW, GREY = (
    (200, 30, 30),
    (30, 160, 60),
    (40, 60, 200),
    (230, 200, 40),
    (90, 90, 90),
)


def colour_of(data):
    return Image.open(BytesIO(bytes(data))).convert("RGB").getpixel((10, 10))


class SeedPhotosTests(TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.photos = Path(self.tmp.name)

    def add_photo(self, relative, colour, size=(2000, 1500), fmt="JPEG"):
        path = self.photos / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", size, colour).save(path, fmt)
        return path

    def seed(self, *args):
        out = StringIO()
        call_command(
            "seed_demo_data",
            "--password",
            "seed-pass-123",
            "--photos-dir",
            str(self.photos),
            *args,
            stdout=out,
        )
        return out.getvalue()

    def assertColour(self, data, colour):
        for got, want in zip(colour_of(data), colour, strict=True):
            self.assertAlmostEqual(got, want, delta=12)

    def dish(self, name, restaurant="Kigali Heights Grill"):
        return MenuItem.objects.get(name=name, category__restaurant__name=restaurant)

    def test_photos_go_to_the_restaurant_dish_and_stock_item_they_are_named_after(self):
        self.add_photo("restaurants/kigali-heights-grill.jpg", RED, size=(2400, 1200))
        self.add_photo("dishes/kigali-heights-grill/brochette-yihene.jpg", GREEN)
        self.add_photo("dishes/nyamirambo-spice-house/pilau-ya-kuku.png", BLUE, fmt="PNG")
        self.add_photo("inventory/lake-kivu-coffee-corner/coffee-beans.jpg", YELLOW)

        out = self.seed()

        grill = Restaurant.objects.get(name="Kigali Heights Grill")
        cover = RestaurantCover.objects.get(restaurant=grill)
        # Through the upload pipeline: re-encoded as JPEG and fitted to the cover size.
        self.assertEqual((cover.content_type, cover.width, cover.height), ("image/jpeg", 1600, 800))
        self.assertColour(cover.data, RED)
        self.assertIn("/cover/", image_url_for(grill))
        self.assertEqual(RestaurantCover.objects.count(), 1)

        brochette = MenuItemPhoto.objects.get(item=self.dish("Brochette y'Ihene"))
        self.assertEqual((brochette.width, brochette.height), (1200, 900))
        self.assertColour(brochette.data, GREEN)
        pilau = MenuItemPhoto.objects.get(item=self.dish("Pilau ya Kuku", "Nyamirambo Spice House"))
        self.assertEqual(pilau.content_type, "image/jpeg")
        self.assertColour(pilau.data, BLUE)
        # Dishes without an approved photo still get a placeholder.
        other = MenuItemPhoto.objects.get(item=self.dish("Isombe"))
        self.assertEqual((other.width, other.height), (800, 600))

        # Stock items are matched within their own restaurant.
        beans = InventoryItem.objects.get(
            name="Coffee beans", restaurant__name="Lake Kivu Coffee Corner"
        )
        self.assertColour(InventoryItemPhoto.objects.get(item=beans).data, YELLOW)
        self.assertFalse(
            InventoryItem.objects.get(name="Coffee beans", restaurant=grill).photo_updated_at
        )

        self.assertIn("photo imported: dishes/kigali-heights-grill/brochette-yihene.jpg", out)
        self.assertIn("Approved photos: 4 imported, 0 already in place, 0 kept, 0 failed", out)

    def test_running_again_writes_nothing(self):
        self.add_photo("restaurants/kigali-heights-grill.jpg", RED)
        self.add_photo("dishes/kigali-heights-grill/brochette-yihene.jpg", GREEN)
        self.add_photo("inventory/kigali-heights-grill/beef.jpg", YELLOW)
        self.seed()
        stamps = (
            Restaurant.objects.get(name="Kigali Heights Grill").cover_updated_at,
            self.dish("Brochette y'Ihene").photo_updated_at,
            InventoryItem.objects.get(name="Beef").photo_updated_at,
        )
        counts = (
            RestaurantCover.objects.count(),
            MenuItemPhoto.objects.count(),
            InventoryItemPhoto.objects.count(),
        )

        out = self.seed()

        self.assertEqual(
            (
                Restaurant.objects.get(name="Kigali Heights Grill").cover_updated_at,
                self.dish("Brochette y'Ihene").photo_updated_at,
                InventoryItem.objects.get(name="Beef").photo_updated_at,
            ),
            stamps,
        )
        self.assertEqual(
            (
                RestaurantCover.objects.count(),
                MenuItemPhoto.objects.count(),
                InventoryItemPhoto.objects.count(),
            ),
            counts,
        )
        self.assertIn("Approved photos: 0 imported, 3 already in place, 0 kept, 0 failed", out)

    def test_without_photo_files_dishes_get_placeholders(self):
        self.photos = self.photos / "missing"

        out = self.seed()

        self.assertIn("No approved photos folder", out)
        self.assertFalse(RestaurantCover.objects.exists())
        self.assertFalse(InventoryItemPhoto.objects.exists())
        self.assertEqual(MenuItemPhoto.objects.count(), MenuItem.objects.count())

    def test_unusable_files_are_reported_and_the_rest_is_imported(self):
        broken = self.photos / "dishes/kigali-heights-grill/isombe.jpg"
        broken.parent.mkdir(parents=True)
        broken.write_bytes(b"not a photo")
        self.add_photo("dishes/kigali-heights-grill/sambaza.png", BLUE, fmt="GIF")
        self.add_photo("dishes/kigali-heights-grill/frites.jpg", GREEN)

        out = self.seed()

        self.assertIn(
            "photo failed: dishes/kigali-heights-grill/isombe.jpg: "
            "This file is not a photo we can read.",
            out,
        )
        self.assertIn(
            "photo failed: dishes/kigali-heights-grill/sambaza.png: "
            "Upload a JPEG, PNG or WebP photo.",
            out,
        )
        self.assertIn("1 imported, 0 already in place, 0 kept, 2 failed", out)
        # A dish whose file could not be used falls back to its placeholder.
        isombe = MenuItemPhoto.objects.get(item=self.dish("Isombe"))
        self.assertEqual((isombe.width, isombe.height), (800, 600))
        self.assertColour(MenuItemPhoto.objects.get(item=self.dish("Frites")).data, GREEN)

    def test_photos_of_their_own_are_kept_unless_replace_photos(self):
        self.seed("--no-photos")
        grill = Restaurant.objects.get(name="Kigali Heights Grill")
        grill.image_url = "https://example.com/grill.jpg"
        grill.save()
        brochette = self.dish("Brochette y'Ihene")
        set_item_photo(item=brochette, upload=placeholder_photo("Mine", "Uploaded"))
        own_dish = bytes(MenuItemPhoto.objects.get(item=brochette).data)
        beef = InventoryItem.objects.get(name="Beef")
        set_inventory_photo(item=beef, upload=placeholder_photo("Beef", "Stock"), actor=grill.owner)
        own_stock = bytes(InventoryItemPhoto.objects.get(item=beef).data)
        self.add_photo("restaurants/kigali-heights-grill.jpg", RED)
        self.add_photo("dishes/kigali-heights-grill/brochette-yihene.jpg", GREEN)
        self.add_photo("inventory/kigali-heights-grill/beef.jpg", YELLOW)

        out = self.seed()

        grill.refresh_from_db()
        self.assertEqual(grill.image_url, "https://example.com/grill.jpg")
        self.assertFalse(RestaurantCover.objects.exists())
        self.assertEqual(bytes(MenuItemPhoto.objects.get(item=brochette).data), own_dish)
        self.assertEqual(bytes(InventoryItemPhoto.objects.get(item=beef).data), own_stock)
        self.assertIn(
            "photo kept: dishes/kigali-heights-grill/brochette-yihene.jpg "
            "(the item has a photo of its own)",
            out,
        )
        self.assertIn("0 imported, 0 already in place, 3 kept, 0 failed", out)

        out = self.seed("--replace-photos")

        grill.refresh_from_db()
        self.assertEqual(grill.image_url, "")
        self.assertColour(RestaurantCover.objects.get(restaurant=grill).data, RED)
        self.assertColour(MenuItemPhoto.objects.get(item=brochette).data, GREEN)
        self.assertColour(InventoryItemPhoto.objects.get(item=beef).data, YELLOW)
        self.assertIn("3 imported, 0 already in place, 0 kept, 0 failed", out)

    def test_an_approved_photo_replaces_a_placeholder_from_an_earlier_run(self):
        self.seed()
        isombe = self.dish("Isombe")
        self.assertEqual(MenuItemPhoto.objects.get(item=isombe).width, 800)

        self.add_photo("dishes/kigali-heights-grill/isombe.jpg", GREEN)
        out = self.seed()

        self.assertColour(MenuItemPhoto.objects.get(item=isombe).data, GREEN)
        self.assertIn("photo imported: dishes/kigali-heights-grill/isombe.jpg", out)

    def test_an_approved_stock_photo_shows_on_linked_dishes_without_their_own(self):
        self.seed()
        brochette = self.dish("Brochette y'Inka")  # linked to Beef, has a placeholder
        self.assertTrue(brochette.photo_updated_at)

        self.add_photo("inventory/kigali-heights-grill/beef.jpg", GREY)
        self.seed()

        beef = InventoryItem.objects.get(name="Beef")
        self.assertColour(InventoryItemPhoto.objects.get(item=beef).data, GREY)
        # The placeholder made way for the stock photo; a dish without links keeps its own.
        brochette.refresh_from_db()
        self.assertIsNone(brochette.photo_updated_at)
        self.assertIn(f"?v=i{beef.pk}-", photo_url_for(brochette))
        response = self.client.get(photo_url_for(brochette))
        self.assertEqual((response.status_code, response["Content-Type"]), (200, "image/jpeg"))
        self.assertColour(response.content, GREY)
        self.assertTrue(self.dish("Isombe").photo_updated_at)

    def test_files_that_match_nothing_are_reported(self):
        self.add_photo("dishes/kigali-heights-grill/not-on-the-menu.jpg", RED)
        self.add_photo("restaurants/unknown-place.jpg", RED)

        out = self.seed()

        self.assertIn("photo unmatched: dishes/kigali-heights-grill/not-on-the-menu.jpg", out)
        self.assertIn("photo unmatched: restaurants/unknown-place.jpg", out)
        self.assertIn("0 failed, 2 unmatched", out)

    def test_no_photos_skips_approved_photos_too(self):
        self.add_photo("restaurants/kigali-heights-grill.jpg", RED)

        self.seed("--no-photos")

        self.assertFalse(RestaurantCover.objects.exists())
        self.assertFalse(MenuItemPhoto.objects.exists())

    def test_replace_photos_leaves_covers_and_stock_without_an_approved_photo_alone(self):
        self.seed("--no-photos")
        grill = Restaurant.objects.get(name="Kigali Heights Grill")
        grill.image_url = "https://example.com/grill.jpg"
        grill.save()
        beef = InventoryItem.objects.get(name="Beef")
        set_inventory_photo(item=beef, upload=placeholder_photo("Beef", "Stock"), actor=grill.owner)
        own_stock = bytes(InventoryItemPhoto.objects.get(item=beef).data)

        self.seed("--replace-photos")

        grill.refresh_from_db()
        self.assertEqual(grill.image_url, "https://example.com/grill.jpg")
        self.assertEqual(bytes(InventoryItemPhoto.objects.get(item=beef).data), own_stock)

    def test_the_shared_folder_is_in_the_repository(self):
        for folder in ("restaurants", "dishes", "inventory"):
            self.assertTrue((SEED_PHOTOS_DIR / folder).is_dir())
        self.assertTrue((SEED_PHOTOS_DIR / "README.md").is_file())


# A complete production environment, as config.settings.production requires it (the same
# values as tests/test_production_hardening.py). The database host does not resolve here.
PRODUCTION_ENVIRONMENT = {
    "DJANGO_DEBUG": "false",
    "DJANGO_SECRET_KEY": "Production-Secret-Value-that-is-long-Enough-123456789!",
    "DJANGO_ALLOWED_HOSTS": "api.example.com,admin.example.com",
    "DB_ENGINE": "django.db.backends.postgresql",
    "POSTGRES_DB": "restaurant_prod",
    "POSTGRES_USER": "restaurant_service",
    "POSTGRES_PASSWORD": "a-unique-production-database-password",
    "POSTGRES_HOST": "postgres.internal",
    "POSTGRES_PORT": "5432",
}
BACKEND_DIR = Path(__file__).resolve().parents[3]


class SeedProductionGuardTests(TestCase):
    def test_only_development_and_test_settings_outside_a_production_environment_may_seed(self):
        development_env = {**PRODUCTION_ENVIRONMENT, "DJANGO_DEBUG": "true"}  # like .env
        self.assertEqual(production_reasons("config.settings.development", {}), [])
        self.assertEqual(production_reasons("config.settings.test", development_env), [])

        for module in ("config.settings.production", "config.settings.base", "config.staging"):
            reasons = production_reasons(module, {})
            self.assertEqual(len(reasons), 1, module)
            self.assertIn(f"settings module is {module}", reasons[0])

        # manage.py falls back to the development settings when DJANGO_SETTINGS_MODULE is
        # unset: a production environment is refused all the same.
        self.assertEqual(
            production_reasons("config.settings.development", PRODUCTION_ENVIRONMENT),
            ["the environment holds a complete production configuration"],
        )
        self.assertEqual(
            len(production_reasons("config.settings.production", PRODUCTION_ENVIRONMENT)), 2
        )

    def test_the_command_refuses_and_writes_nothing_unless_allowed(self):
        cases = [
            (self.settings(SETTINGS_MODULE="config.settings.production"), "settings module"),
            (
                patch.dict(os.environ, PRODUCTION_ENVIRONMENT, clear=True),
                "complete production configuration",
            ),
        ]
        for context, reason in cases:
            with self.subTest(reason=reason), context:
                with self.assertRaisesMessage(CommandError, reason):
                    call_command("seed_demo_data", "--password", "x", stdout=StringIO())
                self.assertFalse(Restaurant.objects.exists())

        with self.settings(SETTINGS_MODULE="config.settings.production"):
            call_command(
                "seed_demo_data",
                "--password",
                "seed-pass-123",
                "--no-photos",
                "--allow-production",
                stdout=StringIO(),
            )
        self.assertEqual(Restaurant.objects.count(), 3)

    def run_manage_py(self, environment):
        """seed_demo_data through manage.py in a fresh process, with only ``environment``."""
        keep = ("PATH", "SYSTEMROOT", "HOME", "PYTHONPATH")
        env = {name: os.environ[name] for name in keep if name in os.environ}
        env.update(environment, PYTHONDONTWRITEBYTECODE="1")
        return subprocess.run(
            [sys.executable, "manage.py", "seed_demo_data", "--no-photos"],
            cwd=BACKEND_DIR,
            env=env,
            capture_output=True,
            check=False,
            text=True,
            timeout=120,
        )

    def test_production_settings_module_is_refused_before_touching_the_database(self):
        result = self.run_manage_py(
            {**PRODUCTION_ENVIRONMENT, "DJANGO_SETTINGS_MODULE": "config.settings.production"}
        )

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("does not run against production", result.stderr)
        self.assertIn("settings module is config.settings.production", result.stderr)

    def test_release_container_without_a_settings_module_is_refused(self):
        # The image sets no DJANGO_SETTINGS_MODULE, so manage.py uses the development settings.
        result = self.run_manage_py(PRODUCTION_ENVIRONMENT)

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("does not run against production", result.stderr)
        self.assertIn("complete production configuration", result.stderr)
        self.assertNotIn("settings module", result.stderr)
