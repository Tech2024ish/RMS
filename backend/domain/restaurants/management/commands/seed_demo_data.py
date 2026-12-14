"""
Seed the database with restaurants and their menus, so the app shows real data
from the API instead of an in-browser demo.

    python backend/manage.py seed_demo_data --password <password>
    python backend/manage.py seed_demo_data --owner-email you@example.com

Safe to re-run: restaurants, dishes, tables and stock that already exist are
kept as they are, and nothing is deleted. Use --reset-menus to bring the seeded
restaurants' prices and descriptions back to the values below.

Seeded dishes without a photo get a generated placeholder (a coloured card with the
dish's initials). Photos that were uploaded are never replaced. Use --no-photos to skip.
"""

import os
import zlib
from datetime import time
from decimal import Decimal
from io import BytesIO

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageDraw, ImageFont

from domain.inventory.models import InventoryItem, InventoryMovement
from domain.menu.models import MenuCategory, MenuItem
from domain.menu.photos import set_item_photo
from domain.restaurants.models import (
    OpeningHours,
    Restaurant,
    RestaurantMembership,
    RestaurantTable,
)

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
                ("Sambusa Trio", "Beef and vegetable sambusa with Akabanga chili", "4.50"),
                ("Avocat Vinaigrette", "Avocado, tomato, red onion and lime", "5.00"),
                ("Imyumbati Ikaranze", "Crispy fried cassava with pili-pili mayo", "3.50"),
            ],
            "Mains": [
                ("Brochette y'Ihene", "Three goat skewers with grilled plantain", "12.00"),
                ("Brochette y'Inka", "Three beef skewers with frites and salad", "11.00"),
                ("Isombe", "Pounded cassava leaves with peanut and palm oil", "9.50"),
                ("Tilapia Grillée", "Whole Lake Kivu tilapia with frites", "15.00"),
                ("Sambaza", "Crispy fried Lake Kivu sardines with lemon", "8.00"),
                ("Agatogo y'Inkoko", "Green plantain stewed with free-range chicken", "11.50"),
            ],
            "Sides": [
                ("Ibitoki Byokeje", "Grilled plantain", "3.00"),
                ("Frites", "Hand-cut chips", "2.50"),
                ("Ubugali", "Maize meal", "2.00"),
            ],
            "Drinks": [
                ("Huye Mountain Coffee", "Single-origin, from Huye", "3.00"),
                ("Icyayi", "Spiced African milk tea", "2.50"),
                ("Inyange Passion Juice", "500 ml", "2.50"),
                ("Inyange Water", "500 ml", "1.00"),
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
                ("Bhajia", "Spiced potato fritters with tamarind", "3.00"),
                ("Mshikaki", "Marinated beef skewers, Zanzibar style", "4.50"),
            ],
            "Curries": [
                ("Pilau ya Kuku", "Spiced rice with chicken and kachumbari", "8.50"),
                ("Maharage ya Nazi", "Red beans in coconut curry, with chapati", "6.00"),
                ("Samaki wa Kupaka", "Grilled tilapia in coconut and tamarind sauce", "10.00"),
                ("Biryani ya Mboga", "Basmati, seasonal vegetables, raita", "7.50"),
            ],
            "Breads": [
                ("Chapati", "", "1.00"),
                ("Garlic naan", "", "1.50"),
            ],
            "Drinks": [
                ("Mango lassi", "", "2.50"),
                ("Juisi ya Ukwaju", "Chilled tamarind juice", "2.00"),
                ("Chai Masala", "Spiced milk tea", "1.50"),
            ],
            "Desserts": [
                ("Mandazi", "Cardamom doughnuts, four pieces", "2.00"),
            ],
        },
        "stock": [
            ("Chicken", "kg", "15", "4"),
            ("Basmati rice", "kg", "25", "5"),
            ("Coconut milk", "l", "12", "3"),
            ("Flour", "kg", "20", "5"),
            ("Mango", "kg", "8", "2"),
        ],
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
                ("Espresso", "", "2.00"),
                ("Cappuccino", "", "3.00"),
                ("Iced latte", "", "3.50"),
                (
                    "Kivu Single-Origin Pour-over",
                    "Rotating beans from Lake Kivu washing stations",
                    "4.00",
                ),
            ],
            "Breakfast": [
                ("Rolex", "Chapati rolled with egg and vegetables", "3.50"),
                ("Avocado toast", "Sourdough, avocado, poached egg", "6.00"),
                ("Banana Pancakes", "With Rwandan honey", "5.50"),
            ],
            "Lunch": [
                ("Chicken Shawarma Wrap", "Grilled chicken, salad, garlic sauce", "7.00"),
                ("Lentil soup", "With bread", "5.00"),
            ],
            "Pastries": [
                ("Banana bread", "", "2.50"),
                ("Butter Croissant", "", "2.00"),
            ],
        },
        "stock": [
            ("Coffee beans", "kg", "10", "2"),
            ("Milk", "l", "30", "8"),
            ("Eggs", "each", "120", "30"),
            ("Bread", "each", "20", "5"),
        ],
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


def placeholder_photo(dish_name: str, category_name: str) -> ContentFile:
    """A PNG placeholder for a dish: a soft gradient, a plate and the dish's initials."""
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

    words = [w for w in dish_name.replace("'", " ").split() if w[:1].isalpha()]
    initials = "".join(w[0] for w in words[:2]).upper() or "?"
    font = ImageFont.load_default(size=int(r * 0.7))
    draw.text((cx, cy), initials, fill=dark, font=font, anchor="mm")

    out = BytesIO()
    image.save(out, "PNG")
    return ContentFile(out.getvalue(), name="placeholder.png")


class Command(BaseCommand):
    help = "Seed restaurants, menus, tables, opening hours and stock for local use."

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
            help="Set seeded dishes back to the prices and descriptions in this command.",
        )
        parser.add_argument(
            "--no-photos",
            action="store_true",
            help="Do not add placeholder photos to seeded dishes that have none.",
        )

    @transaction.atomic
    def handle(self, *args, owner_email, password, no_team, reset_menus, no_photos, **options):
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
            self._seed_restaurant(spec, owner, team, reset_menus, add_photos=not no_photos)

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

    def _seed_restaurant(self, spec, owner, team, reset_menus, add_photos):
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
                if add_photos and not item.photo_updated_at:
                    set_item_photo(item=item, upload=placeholder_photo(name, category_name))
                    photos += 1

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

        self.stdout.write(
            f"  {len(spec['menu'])} categories, {dishes} dishes, "
            f"{len(spec['tables'])} tables, {len(spec['stock'])} stock items, "
            f"{photos} placeholder photos added"
        )
