"""
Seed the database with restaurants and their menus, so the app shows real data
from the API instead of an in-browser demo.

    python backend/manage.py seed_demo_data --password <password>
    python backend/manage.py seed_demo_data --owner-email you@example.com

Safe to re-run: restaurants, dishes, tables and stock that already exist are
kept as they are, and nothing is deleted. Use --reset-menus to bring the seeded
restaurants' prices (in RWF), currency and descriptions back to the values below.

Seeded dishes without a photo get a generated placeholder (a coloured card with a plate
and a food icon: a cup for drinks, a fork and knife otherwise). Photos that were uploaded
are never replaced. Use --no-photos to skip photos, or --replace-photos to replace the
seeded items' own photos too (see its help for exactly what changes).
Seeded dishes are linked to the stock items they are made from (MenuItem.ingredients), with
the amount one serving uses; completing an order uses that much stock. A dish whose stock
item has a photo shows that photo instead of a placeholder.

Approved demo photos shared through Git (seed_photos/, see its README) are attached to the
seeded restaurants, dishes and stock items they are named after. They go through the same
checks and re-encoding as uploads, never replace a photo of the item's own (an upload or a
linked image; a generated placeholder does not count), and are not written again when they
are already in place. The command refuses to run against production (see production_reasons).

Docker Compose runs it with --if-empty on every start: a new database gets the demo data
(when RMS_DEMO_PASSWORD is set), and one with any account or restaurant is left alone.
"""

import os
import zlib
from datetime import time
from decimal import Decimal
from functools import partial
from io import BytesIO
from pathlib import Path

from common.images import prepare_photo
from config.settings.production_validation import validate_production_environment
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ImproperlyConfigured
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify
from PIL import Image, ImageDraw
from rest_framework.exceptions import ValidationError

from domain.inventory.models import InventoryItem, InventoryItemPhoto, InventoryMovement
from domain.inventory.photos import MAX_SIDE as STOCK_MAX_SIDE
from domain.inventory.photos import set_inventory_photo
from domain.menu.models import MenuCategory, MenuItem, MenuItemIngredient, MenuItemPhoto
from domain.menu.photos import MAX_SIDE as DISH_MAX_SIDE
from domain.menu.photos import remove_item_photo, set_item_photo
from domain.menu.stock import ingredient_with_photo
from domain.restaurants.covers import MAX_SIDE as COVER_MAX_SIDE
from domain.restaurants.covers import set_cover
from domain.restaurants.models import (
    OpeningHours,
    Restaurant,
    RestaurantCover,
    RestaurantMembership,
    RestaurantTable,
)

# Approved demo photos, named after what they show (see seed_photos/README.md):
#   restaurants/<restaurant>.jpg, dishes/<restaurant>/<dish>.jpg, inventory/<restaurant>/<item>.jpg
SEED_PHOTOS_DIR = Path(__file__).resolve().parents[1] / "seed_photos"
PHOTO_SUFFIXES = (".jpg", ".jpeg", ".png", ".webp")

# The only settings modules the command runs with; any other (production, base, a future
# staging module) is refused.
DEVELOPMENT_SETTINGS = ("config.settings.development", "config.settings.test")


def production_reasons(settings_module: str, environment) -> list[str]:
    """Why this run may be against production; empty for a development or test configuration.

    The environment is checked as well as the settings module: manage.py falls back to the
    development settings when DJANGO_SETTINGS_MODULE is unset, so a release container started
    without it would otherwise seed its production database.
    """
    reasons = []
    if settings_module not in DEVELOPMENT_SETTINGS:
        reasons.append(f"the settings module is {settings_module}, not development or test")
    try:
        validate_production_environment(environment)
    except ImproperlyConfigured:
        pass  # Not a complete production environment.
    else:
        reasons.append("the environment holds a complete production configuration")
    return reasons


DEMO_OWNER_EMAIL = "owner@rms.demo"
DEMO_TEAM = [
    ("manager@rms.demo", "Eric", "Mugisha", RestaurantMembership.Role.MANAGER),
    ("staff@rms.demo", "Aline", "Ingabire", RestaurantMembership.Role.STAFF),
]
DEMO_CUSTOMER = ("customer@rms.demo", "Claire", "Mukamana")

# weekday 0 = Monday. closes_at 00:00 means midnight.
EVERY_DAY = {day: (time(11, 0), time(22, 0)) for day in range(7)}
LATE_WEEKENDS = {**EVERY_DAY, 4: (time(11, 0), time(0, 0)), 5: (time(11, 0), time(0, 0))}
CAFE_HOURS = {day: (time(7, 0), time(19, 0)) for day in range(6)}

RESTAURANTS = [
    {
        "fields": {
            "name": "Kigali Heights Grill",
            "description": "Grilled brochettes, isombe and Rwandan coffee with a view of the city.",
            "address": "KG 7 Ave, Kigali Heights",
            "phone": "+250 788 000 111",
            "cuisine": "Rwandan",
            "price_level": 2,
            "neighborhood": "Kacyiru",
            "tags": ["grill", "local", "outdoor seating"],
        },
        "tables": [2, 2, 4, 4, 4, 6, 6, 8],
        "hours": LATE_WEEKENDS,
        "menu": {
            "Starters": [
                ("Sambusa Trio", "Beef and vegetable sambusa with Akabanga chili", "2500"),
                ("Avocat Vinaigrette", "Avocado, tomato, red onion and lime", "3000"),
                ("Imyumbati Ikaranze", "Crispy fried cassava with pili-pili mayo", "2000"),
            ],
            "Mains": [
                ("Brochette y'Ihene", "Three goat skewers with grilled plantain", "5500"),
                ("Brochette y'Inka", "Three beef skewers with frites and salad", "6000"),
                ("Isombe", "Pounded cassava leaves with peanut and palm oil", "4000"),
                ("Tilapia Grillée", "Whole Lake Kivu tilapia with frites", "10000"),
                ("Sambaza", "Crispy fried Lake Kivu sardines with lemon", "5000"),
                ("Agatogo y'Inkoko", "Green plantain stewed with free-range chicken", "6000"),
            ],
            "Sides": [
                ("Ibitoki Byokeje", "Grilled plantain", "1500"),
                ("Frites", "Hand-cut chips", "1500"),
                ("Ubugali", "Maize meal", "1000"),
            ],
            "Drinks": [
                ("Huye Mountain Coffee", "Single-origin, from Huye", "2000"),
                ("Icyayi", "Spiced African milk tea", "1500"),
                ("Inyange Passion Juice", "500 ml", "1500"),
                ("Inyange Water", "500 ml", "500"),
            ],
        },
        "stock": [
            ("Goat meat", "kg", "20", "5"),
            ("Beef", "kg", "15", "5"),
            ("Tilapia", "each", "30", "8"),
            ("Plantain", "each", "60", "15"),
            ("Coffee beans", "kg", "5", "1"),
            ("Passion fruit", "kg", "10", "3"),
        ],
        "ingredients": {
            "Brochette y'Ihene": [("Goat meat", "0.25")],
            "Brochette y'Inka": [("Beef", "0.25")],
            "Tilapia Grillée": [("Tilapia", "1")],
            "Agatogo y'Inkoko": [("Plantain", "3")],
            "Ibitoki Byokeje": [("Plantain", "2")],
            "Huye Mountain Coffee": [("Coffee beans", "0.018")],
            "Inyange Passion Juice": [("Passion fruit", "0.2")],
        },
    },
    {
        "fields": {
            "name": "Nyamirambo Spice House",
            "description": "Swahili coast and Indian-inspired dishes from the heart of Nyamirambo.",
            "address": "KN 2 St, Nyamirambo",
            "phone": "+250 788 000 222",
            "cuisine": "Swahili",
            "price_level": 1,
            "neighborhood": "Nyamirambo",
            "tags": ["spicy", "vegetarian options", "family"],
        },
        "tables": [2, 4, 4, 4, 6, 6],
        "hours": EVERY_DAY,
        "menu": {
            "Small plates": [
                ("Bhajia", "Spiced potato fritters with tamarind", "1500"),
                ("Mshikaki", "Marinated beef skewers, Zanzibar style", "2000"),
            ],
            "Curries": [
                ("Pilau ya Kuku", "Spiced rice with chicken and kachumbari", "4500"),
                ("Maharage ya Nazi", "Red beans in coconut curry, with chapati", "3000"),
                ("Samaki wa Kupaka", "Grilled tilapia in coconut and tamarind sauce", "7500"),
                ("Biryani ya Mboga", "Basmati, seasonal vegetables, raita", "4000"),
            ],
            "Breads": [
                ("Chapati", "", "500"),
                ("Garlic naan", "", "1000"),
            ],
            "Drinks": [
                ("Mango lassi", "", "2000"),
                ("Juisi ya Ukwaju", "Chilled tamarind juice", "1500"),
                ("Chai Masala", "Spiced milk tea", "1000"),
            ],
            "Desserts": [
                ("Mandazi", "Cardamom doughnuts, four pieces", "1000"),
            ],
        },
        "stock": [
            ("Chicken", "kg", "15", "4"),
            ("Basmati rice", "kg", "25", "5"),
            ("Coconut milk", "l", "12", "3"),
            ("Flour", "kg", "20", "5"),
            ("Mango", "kg", "8", "2"),
        ],
        "ingredients": {
            "Pilau ya Kuku": [("Chicken", "0.25"), ("Basmati rice", "0.15")],
            "Biryani ya Mboga": [("Basmati rice", "0.15")],
            "Maharage ya Nazi": [("Coconut milk", "0.1")],
            "Samaki wa Kupaka": [("Coconut milk", "0.15")],
            "Chapati": [("Flour", "0.1")],
            "Garlic naan": [("Flour", "0.12")],
            "Mandazi": [("Flour", "0.08")],
            "Mango lassi": [("Mango", "0.15")],
        },
    },
    {
        "fields": {
            "name": "Lake Kivu Coffee Corner",
            "description": "Speciality coffee, breakfast and light lunches near the convention centre.",
            "address": "KG 2 Roundabout, Kimihurura",
            "phone": "+250 788 000 333",
            "cuisine": "Café",
            "price_level": 2,
            "neighborhood": "Kimihurura",
            "tags": ["coffee", "breakfast", "wifi"],
            "accepts_reservations": False,
        },
        "tables": [2, 2, 2, 4, 4],
        "hours": CAFE_HOURS,
        "menu": {
            "Coffee": [
                ("Espresso", "", "1500"),
                ("Cappuccino", "", "2500"),
                ("Iced latte", "", "3000"),
                (
                    "Kivu Single-Origin Pour-over",
                    "Rotating beans from Lake Kivu washing stations",
                    "3500",
                ),
            ],
            "Breakfast": [
                ("Rolex", "Chapati rolled with egg and vegetables", "2000"),
                ("Avocado toast", "Sourdough, avocado, poached egg", "4000"),
                ("Banana Pancakes", "With Rwandan honey", "4000"),
            ],
            "Lunch": [
                ("Chicken Shawarma Wrap", "Grilled chicken, salad, garlic sauce", "5000"),
                ("Lentil soup", "With bread", "3000"),
            ],
            "Pastries": [
                ("Banana bread", "", "1500"),
                ("Butter Croissant", "", "1500"),
            ],
        },
        "stock": [
            ("Coffee beans", "kg", "10", "2"),
            ("Milk", "l", "30", "8"),
            ("Eggs", "each", "120", "30"),
            ("Bread", "each", "20", "5"),
        ],
        "ingredients": {
            "Espresso": [("Coffee beans", "0.018")],
            "Cappuccino": [("Coffee beans", "0.018"), ("Milk", "0.15")],
            "Iced latte": [("Coffee beans", "0.018"), ("Milk", "0.2")],
            "Rolex": [("Eggs", "2")],
            "Avocado toast": [("Bread", "1")],
            "Banana Pancakes": [("Eggs", "2"), ("Milk", "0.1")],
        },
    },
]


# Warm, food-friendly background colours for placeholder photos (picked per category).
PLACEHOLDER_COLOURS = [
    (196, 90, 48),
    (214, 140, 52),
    (120, 140, 70),
    (60, 120, 110),
    (150, 70, 80),
    (90, 90, 140),
    (170, 110, 70),
]
PLACEHOLDER_SIZE = (800, 600)


# Categories that get a cup on their placeholder; every other dish gets a fork and knife.
DRINK_WORDS = ("drink", "coffee", "tea", "juice", "beverage", "bar", "cocktail", "wine")


def _is_drink(category_name: str) -> bool:
    name = category_name.lower()
    return any(word in name for word in DRINK_WORDS)


def _draw_fork_and_knife(draw, cx, cy, size, colour):
    """A fork on the left and a knife on the right, ``size`` tall, centred on (cx, cy)."""
    top, bottom = cy - size // 2, cy + size // 2
    gap = int(size * 0.24)
    # Fork: three tines on a rounded base, then the handle.
    fx = cx - gap
    tine, spread = max(4, size // 22), int(size * 0.11)
    tines_end = top + int(size * 0.32)
    for dx in (-spread, 0, spread):
        draw.rounded_rectangle(
            (fx + dx - tine // 2, top, fx + dx + tine // 2, tines_end),
            radius=tine // 2,
            fill=colour,
        )
    neck = tines_end + int(size * 0.12)
    draw.rounded_rectangle(
        (fx - spread - tine // 2, tines_end - tine, fx + spread + tine // 2, neck),
        radius=int(size * 0.07),
        fill=colour,
    )
    handle = max(8, size // 12)
    draw.rounded_rectangle(
        (fx - handle // 2, neck - tine, fx + handle // 2, bottom), radius=handle // 2, fill=colour
    )
    # Knife: a blade rounded at the tip on its cutting side, then the handle.
    kx = cx + gap
    blade = int(size * 0.11)
    blade_end = top + int(size * 0.55)
    draw.polygon(
        [
            (kx - handle // 2, blade_end),
            (kx - handle // 2, top + blade),
            (kx + blade // 2, top),
            (kx + handle // 2 + blade // 3, top + blade // 2),
            (kx + handle // 2 + blade // 3, blade_end),
        ],
        fill=colour,
    )
    draw.rounded_rectangle(
        (kx - handle // 2, blade_end - handle, kx + handle // 2, bottom),
        radius=handle // 2,
        fill=colour,
    )


def _draw_cup(draw, cx, cy, size, colour):
    """A cup on a saucer with steam, ``size`` tall, centred on (cx, cy)."""
    top, bottom = cy - size // 2, cy + size // 2
    line = max(6, size // 20)
    width = int(size * 0.62)
    left = cx - width // 2 - int(size * 0.08)
    cup_top = top + int(size * 0.36)
    cup_bottom = bottom - int(size * 0.12)
    # Handle first, so the cup body covers its inner half.
    draw.ellipse(
        (
            left + width - int(size * 0.14),
            cup_top + int(size * 0.06),
            left + width + int(size * 0.2),
            cup_top + int(size * 0.36),
        ),
        outline=colour,
        width=line,
    )
    draw.rounded_rectangle(
        (left, cup_top, left + width, cup_bottom), radius=int(size * 0.14), fill=colour
    )
    draw.rectangle((left, cup_top, left + width, cup_top + int(size * 0.1)), fill=colour)
    draw.rounded_rectangle(
        (cx - int(size * 0.5), cup_bottom + line // 2, cx + int(size * 0.42), bottom),
        radius=line,
        fill=colour,
    )
    # Steam: three wavy strokes above the cup.
    for dx in (-int(size * 0.17), 0, int(size * 0.17)):
        x = left + width // 2 + dx
        wave = int(size * 0.06)
        steam_top, steam_bottom = top, cup_top - int(size * 0.06)
        mid = (steam_top + steam_bottom) // 2
        draw.arc((x - wave, steam_top, x + wave, mid + line), 90, 270, fill=colour, width=line)
        draw.arc((x - wave, mid - line, x + wave, steam_bottom), 270, 90, fill=colour, width=line)


def placeholder_photo(dish_name: str, category_name: str) -> ContentFile:
    """A PNG placeholder for a dish: a soft gradient, a plate and a food icon.

    Drinks get a cup; everything else a fork and knife. ``dish_name`` is kept for callers
    and future variations.
    """
    width, height = PLACEHOLDER_SIZE
    base = PLACEHOLDER_COLOURS[zlib.crc32(category_name.encode()) % len(PLACEHOLDER_COLOURS)]
    dark = tuple(int(c * 0.55) for c in base)

    image = Image.new("RGB", PLACEHOLDER_SIZE)
    draw = ImageDraw.Draw(image)
    for y in range(height):
        t = y / (height - 1)
        draw.line(
            [(0, y), (width, y)],
            fill=tuple(int(b + (d - b) * t) for b, d in zip(base, dark, strict=True)),
        )

    cx, cy, r = width // 2, height // 2, int(height * 0.34)
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(250, 246, 240))
    inner = int(r * 0.78)
    draw.ellipse((cx - inner, cy - inner, cx + inner, cy + inner), outline=base, width=6)

    icon = int(inner * 1.15)
    if _is_drink(category_name):
        _draw_cup(draw, cx, cy, icon, dark)
    else:
        _draw_fork_and_knife(draw, cx, cy, icon, dark)

    out = BytesIO()
    image.save(out, "PNG")
    return ContentFile(out.getvalue(), name="placeholder.png")


def _stored_photo(model, **lookup) -> bytes | None:
    """The JPEG bytes stored for one photo row, or None without one."""
    data = model.objects.filter(**lookup).values_list("data", flat=True).first()
    return None if data is None else bytes(data)


def _reason(error: ValidationError) -> str:
    detail = (
        error.detail.get("image", error.detail) if isinstance(error.detail, dict) else error.detail
    )
    return str(detail[0] if isinstance(detail, list) else detail)


class Command(BaseCommand):
    help = (
        "Seed restaurants, menus, tables, opening hours, stock and approved demo photos "
        "for local use. Runs only with the development or test settings, and not in an "
        "environment that holds a production configuration."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--owner-email",
            default=DEMO_OWNER_EMAIL,
            help=f"Account that owns restaurants this run creates (default {DEMO_OWNER_EMAIL}). "
            "An existing account is used as it is; a new one needs --password.",
        )
        parser.add_argument(
            "--password",
            default=os.environ.get("RMS_DEMO_PASSWORD", ""),
            help="Password for accounts this command creates (or set RMS_DEMO_PASSWORD). "
            "Existing accounts keep their password.",
        )
        parser.add_argument(
            "--no-team",
            action="store_true",
            help="Do not create the demo manager, staff and customer accounts.",
        )
        parser.add_argument(
            "--reset-menus",
            action="store_true",
            help="Set seeded dishes back to the RWF prices and descriptions in this command.",
        )
        parser.add_argument(
            "--no-photos",
            action="store_true",
            help="Add no photos: neither approved demo photos nor dish placeholders.",
        )
        parser.add_argument(
            "--replace-photos",
            action="store_true",
            help="Also replace photos of their own (uploads and linked cover images) on the "
            "seeded restaurants, dishes and stock items. A cover or stock photo is replaced "
            "only by its approved photo; without one it is left alone. A dish gets its "
            "approved photo; without a usable one, it loses its own photo when a linked stock "
            "item has one (that photo shows instead), and otherwise gets a new placeholder. "
            "A photo identical to the approved one is not rewritten, and nothing outside the "
            "seeded restaurants is touched.",
        )
        parser.add_argument(
            "--photos-dir",
            type=Path,
            default=SEED_PHOTOS_DIR,
            help="Folder of approved demo photos (default: the seed_photos folder in the repo).",
        )
        parser.add_argument(
            "--allow-production",
            action="store_true",
            help="Run even though the settings module is not the development or test one, or "
            "the environment holds a production configuration (only for a controlled demo "
            "server).",
        )
        parser.add_argument(
            "--if-empty",
            action="store_true",
            help="Seed only a new database, one without accounts or restaurants. Otherwise, or "
            "without a password or in production, say why and change nothing (no error).",
        )

    def handle(self, *args, allow_production, if_empty, **options):
        # Checked before the transaction opens, so a refused run never touches the database.
        reasons = production_reasons(str(settings.SETTINGS_MODULE), os.environ)
        if if_empty:
            skipped = self._skip_reason(options["password"], bool(reasons and not allow_production))
            if skipped:
                self.stdout.write(f"Demo data not added: {skipped}.")
                return
        if reasons and not allow_production:
            raise CommandError(
                "seed_demo_data adds demo accounts, restaurants and photos, so it does not run "
                f"against production: {'; '.join(reasons)}. "
                "Pass --allow-production only for a controlled demo server."
            )
        self._seed(**options)

    @staticmethod
    def _skip_reason(password, production) -> str:
        """Why --if-empty adds nothing; empty when the database is new and can be seeded."""
        if production:
            return "this is a production configuration"
        if get_user_model().objects.exists() or Restaurant.objects.exists():
            return "the database already has data"
        if not password:
            return "set RMS_DEMO_PASSWORD in .env to fill a new database"
        return ""

    @transaction.atomic
    def _seed(
        self,
        *,
        owner_email,
        password,
        no_team,
        reset_menus,
        no_photos,
        replace_photos,
        photos_dir,
        **options,
    ):
        self.photos_dir = photos_dir
        self.claimed: set[Path] = set()
        self.report: dict[str, list[str]] = {
            "imported": [],
            "unchanged": [],
            "kept": [],
            "failed": [],
        }

        owner = self._account(owner_email, password, "Grace", "Uwase")
        team = []
        if not no_team:
            team = [
                (self._account(email, password, first, last), role)
                for email, first, last, role in DEMO_TEAM
            ]
            email, first, last = DEMO_CUSTOMER
            self._account(email, password, first, last)

        for spec in RESTAURANTS:
            self._seed_restaurant(
                spec, owner, team, reset_menus, add_photos=not no_photos, replace=replace_photos
            )

        if not no_photos:
            self._photo_summary()
        self.stdout.write(self.style.SUCCESS("Done. New restaurants are owned by " + owner.email))

    def _account(self, email, password, first_name, last_name):
        User = get_user_model()
        user = User.objects.filter(email__iexact=email).first()
        if user is not None:
            return user
        if not password:
            raise CommandError(
                f"{email} does not exist yet: pass --password (or set RMS_DEMO_PASSWORD) "
                "so it can be created, or use --owner-email with an existing account."
            )
        user = User.objects.create_user(
            email=email, password=password, first_name=first_name, last_name=last_name
        )
        # Seeded accounts can sign in straight away, without a verification email.
        user.email_verified_at = timezone.now()
        user.save(update_fields=["email_verified_at"])
        self.stdout.write(f"  created account {email}")
        return user

    def _seed_restaurant(self, spec, owner, team, reset_menus, add_photos, replace=False):
        fields = spec["fields"]
        # Found by name whoever owns it, so a restaurant handed to another account
        # is topped up rather than created again under the seed owner.
        restaurant = Restaurant.objects.filter(name=fields["name"]).order_by("id").first()
        created = restaurant is None
        if created:
            restaurant = Restaurant.objects.create(
                owner=owner, review_state=Restaurant.ReviewState.APPROVED, **fields
            )
        self.stdout.write(
            f"{'Created' if created else 'Found  '} {restaurant.name} (owner {restaurant.owner.email})"
        )

        # The prices above are in Rwandan francs, so the currency is reset with them.
        if reset_menus and restaurant.currency != "RWF":
            restaurant.currency = "RWF"
            restaurant.save(update_fields=["currency"])

        for user, role in team:
            RestaurantMembership.objects.get_or_create(
                restaurant=restaurant, user=user, defaults={"role": role}
            )

        for number, capacity in enumerate(spec["tables"], start=1):
            RestaurantTable.objects.get_or_create(
                restaurant=restaurant, table_number=number, defaults={"capacity": capacity}
            )

        if not restaurant.opening_hours.exists():
            OpeningHours.objects.bulk_create(
                OpeningHours(restaurant=restaurant, weekday=day, opens_at=opens, closes_at=closes)
                for day, (opens, closes) in spec["hours"].items()
            )

        dishes = photos = 0
        seeded = []
        for position, (category_name, items) in enumerate(spec["menu"].items()):
            category, _ = MenuCategory.objects.get_or_create(
                restaurant=restaurant, name=category_name, defaults={"position": position}
            )
            for name, description, price in items:
                values = {"description": description, "price": Decimal(price)}
                if reset_menus:
                    item, _ = MenuItem.objects.update_or_create(
                        category=category, name=name, defaults=values
                    )
                else:
                    item, _ = MenuItem.objects.get_or_create(
                        category=category, name=name, defaults=values
                    )
                dishes += 1
                seeded.append((item, category_name))

        for name, unit, opening_stock, reorder_level in spec["stock"]:
            item, item_created = InventoryItem.objects.get_or_create(
                restaurant=restaurant,
                name=name,
                defaults={"unit": unit, "reorder_level": Decimal(reorder_level)},
            )
            if item_created:
                InventoryMovement.objects.create(
                    item=item,
                    movement_type=InventoryMovement.Type.RECEIPT,
                    quantity_delta=Decimal(opening_stock),
                    recorded_by=restaurant.owner,
                    reference="Opening stock",
                )

        # Dishes are linked to the stock they are made from; a dish that has links keeps them
        # (one with none, even if the owner removed them, is linked again).
        # Each link is (stock item, amount one serving uses, in the stock item's unit).
        stock = {i.name: i for i in InventoryItem.objects.filter(restaurant=restaurant)}
        for item, _ in seeded:
            links = spec.get("ingredients", {}).get(item.name)
            if links and not item.ingredients.exists():
                for name, amount in links:
                    MenuItemIngredient.objects.create(
                        menu_item=item, inventory_item=stock[name], quantity=Decimal(amount)
                    )

        approved = set()
        if add_photos:
            approved = self._approved_photos(restaurant, spec, seeded, replace)

        for item, category_name in seeded:
            if not add_photos or item.pk in approved:
                continue
            if ingredient_with_photo(item):
                # The stock photo shows instead: an old placeholder (or, with --replace-photos,
                # any photo of the dish's own) is dropped.
                if item.photo_updated_at and (replace or self._is_placeholder(item, category_name)):
                    remove_item_photo(item=item)
                continue
            if replace or not item.photo_updated_at:
                set_item_photo(item=item, upload=placeholder_photo(item.name, category_name))
                photos += 1

        self.stdout.write(
            f"  {len(spec['menu'])} categories, {dishes} dishes, "
            f"{len(spec['tables'])} tables, {len(spec['stock'])} stock items, "
            f"{photos} placeholder photos added"
        )

    def _approved_photos(self, restaurant, spec, seeded, replace):
        """Attach the approved photos named after this restaurant and its seeded stock items
        and dishes. Returns the ids of the dishes that have an approved photo."""
        owner = restaurant.owner
        folder = slugify(restaurant.name)

        path = self._photo_file(Path("restaurants"), restaurant.name)
        if path:
            self._import_photo(
                path,
                max_side=COVER_MAX_SIDE,
                stored=_stored_photo(RestaurantCover, restaurant=restaurant),
                # An uploaded cover or a linked image is the restaurant's own.
                has_own=bool(restaurant.cover_updated_at or restaurant.image_url),
                replace=replace,
                save=partial(set_cover, restaurant=restaurant, actor=owner),
            )

        stock_names = [name for name, *_ in spec["stock"]]
        for item in InventoryItem.objects.filter(restaurant=restaurant, name__in=stock_names):
            path = self._photo_file(Path("inventory", folder), item.name)
            if path:
                self._import_photo(
                    path,
                    max_side=STOCK_MAX_SIDE,
                    stored=_stored_photo(InventoryItemPhoto, item=item),
                    has_own=bool(item.photo_updated_at),
                    replace=replace,
                    save=partial(set_inventory_photo, item=item, actor=owner),
                )

        approved = set()
        for item, category_name in seeded:
            path = self._photo_file(Path("dishes", folder), item.name)
            if path is None:
                continue
            stored = _stored_photo(MenuItemPhoto, item=item)
            status = self._import_photo(
                path,
                max_side=DISH_MAX_SIDE,
                stored=stored,
                # A placeholder this command drew is not a photo of the dish's own.
                has_own=partial(self._has_own_photo, item, category_name, stored),
                replace=replace,
                save=partial(set_item_photo, item=item),
            )
            if status != "failed":
                approved.add(item.pk)
        return approved

    def _photo_file(self, folder: Path, name: str) -> Path | None:
        """The approved photo for ``name`` in ``folder`` (``<slug>.jpg`` and so on), if any."""
        for suffix in PHOTO_SUFFIXES:
            path = self.photos_dir / folder / f"{slugify(name)}{suffix}"
            if path.is_file():
                self.claimed.add(path.resolve())
                return path
        return None

    def _import_photo(self, path, *, max_side, stored, has_own, replace, save):
        """Store the approved photo at ``path`` with ``save`` (the upload service), unless the
        same photo is stored already or the item has a photo of its own (and not ``replace``).

        Returns "imported", "unchanged", "kept" or "failed", noted for the report.
        """
        label = path.relative_to(self.photos_dir).as_posix()
        try:
            raw = path.read_bytes()
            data, _, _ = prepare_photo(ContentFile(raw, name=path.name), max_side=max_side)
        except ValidationError as error:
            return self._note("failed", f"{label}: {_reason(error)}")
        except OSError as error:
            return self._note("failed", f"{label}: {error.strerror or error}")
        if stored == data:
            return self._note("unchanged", label)
        if not replace and (has_own() if callable(has_own) else has_own):
            return self._note("kept", f"{label} (the item has a photo of its own)")
        save(upload=ContentFile(raw, name=path.name))
        return self._note("imported", label)

    def _note(self, status, line):
        self.report[status].append(line)
        return status

    def _has_own_photo(self, item, category_name, stored):
        return stored is not None and not self._is_placeholder(item, category_name, stored)

    def _is_placeholder(self, item, category_name, stored=None) -> bool:
        """True when the dish's stored photo is the placeholder this command draws for it."""
        if stored is None:
            stored = _stored_photo(MenuItemPhoto, item=item)
        if stored is None:
            return False
        drawn, _, _ = prepare_photo(
            placeholder_photo(item.name, category_name), max_side=DISH_MAX_SIDE
        )
        return stored == drawn

    def _photo_summary(self):
        if not self.photos_dir.is_dir():
            self.stdout.write(f"No approved photos folder at {self.photos_dir}.")
            return
        unmatched = sorted(
            path.relative_to(self.photos_dir).as_posix()
            for path in self.photos_dir.rglob("*")
            if path.suffix.lower() in PHOTO_SUFFIXES and path.resolve() not in self.claimed
        )
        titles = {
            "imported": "imported",
            "unchanged": "already in place",
            "kept": "kept",
            "failed": "failed",
        }
        for status, title in titles.items():
            style = self.style.ERROR if status == "failed" else str
            for line in self.report[status]:
                self.stdout.write(style(f"  photo {title}: {line}"))
        for name in unmatched:
            self.stdout.write(
                self.style.WARNING(
                    f"  photo unmatched: {name} (no seeded restaurant, dish or stock item "
                    "has this name)"
                )
            )
        counts = ", ".join(f"{len(self.report[s])} {t}" for s, t in titles.items())
        self.stdout.write(f"Approved photos: {counts}, {len(unmatched)} unmatched")
