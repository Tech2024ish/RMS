from decimal import Decimal
from io import BytesIO

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from PIL import Image
from rest_framework.exceptions import ValidationError
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.inventory.models import InventoryItem, InventoryMovement
from domain.inventory.photos import set_inventory_photo
from domain.menu.models import MenuCategory, MenuItem
from domain.menu.photos import set_item_photo
from domain.orders.services import create_order
from domain.restaurants.models import Restaurant


def photo(colour):
    out = BytesIO()
    Image.new("RGB", (120, 90), colour).save(out, "JPEG")
    return SimpleUploadedFile("photo.jpg", out.getvalue(), content_type="image/jpeg")


class DishIngredientTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.guest = User.objects.create_user("guest@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(
            owner=self.owner, name="Grill", review_state=Restaurant.ReviewState.APPROVED
        )
        self.category = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        self.dish = MenuItem.objects.create(
            category=self.category, name="Brochette", price=Decimal("11.00")
        )
        self.beef = self.stock("Beef", 15)
        self.plantain = self.stock("Plantain", 60)
        other = Restaurant.objects.create(owner=self.guest, name="Elsewhere")
        self.foreign = InventoryItem.objects.create(restaurant=other, name="Fish", unit="kg")
        self.client.defaults["HTTP_AUTHORIZATION"] = (
            f"Bearer {RefreshToken.for_user(self.owner).access_token}"
        )

    def stock(self, name, quantity, restaurant=None):
        item = InventoryItem.objects.create(
            restaurant=restaurant or self.restaurant, name=name, unit="kg"
        )
        if quantity:
            self.move(item, quantity)
        return item

    def move(self, item, quantity):
        InventoryMovement.objects.create(
            item=item,
            movement_type=InventoryMovement.Type.ADJUSTMENT,
            quantity_delta=Decimal(quantity),
            recorded_by=self.owner,
        )

    def link(self, *items):
        return self.client.patch(
            f"/api/v1/menu/items/{self.dish.pk}/",
            {"ingredients": [i.pk for i in items]},
            content_type="application/json",
        )

    def public_dish(self):
        menu = self.client.get(f"/api/v1/restaurants/{self.restaurant.pk}/menu/").json()
        return menu["categories"][0]["items"][0]

    def test_owner_links_and_unlinks_stock_items_of_the_same_restaurant(self):
        response = self.link(self.beef, self.plantain)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(sorted(response.json()["ingredients"]), [self.beef.pk, self.plantain.pk])
        self.assertEqual(response.json()["out_of_stock_ingredients"], [])

        refused = self.link(self.beef, self.foreign)
        self.assertEqual(refused.status_code, 400)
        self.assertIn("ingredients", refused.json())
        self.assertEqual(self.dish.ingredients.count(), 2)

        self.assertEqual(self.link().json()["ingredients"], [])

    def test_new_dish_can_be_created_with_ingredients(self):
        response = self.client.post(
            "/api/v1/menu/items/",
            {
                "category": self.category.pk,
                "name": "Agatogo",
                "price": "9.00",
                "ingredients": [self.plantain.pk],
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["ingredients"], [self.plantain.pk])

    def test_dish_sells_out_when_a_linked_stock_item_runs_out(self):
        self.link(self.beef, self.plantain)
        self.assertTrue(self.public_dish()["is_available"])

        self.move(self.beef, -15)
        self.assertFalse(self.public_dish()["is_available"])
        owner_view = self.client.get(f"/api/v1/menu/items/{self.dish.pk}/").json()
        # The owner's own switch is unchanged; the reason is listed.
        self.assertTrue(owner_view["is_available"])
        self.assertEqual(owner_view["out_of_stock_ingredients"], ["Beef"])
        with self.assertRaises(ValidationError):
            create_order(
                restaurant=self.restaurant,
                actor=self.guest,
                items=[{"menu_item_id": self.dish.pk, "quantity": 1}],
            )

        # A stock item the restaurant stopped tracking does not block the dish.
        self.beef.is_active = False
        self.beef.save()
        self.assertTrue(self.public_dish()["is_available"])
        order = create_order(
            restaurant=self.restaurant,
            actor=self.guest,
            items=[{"menu_item_id": self.dish.pk, "quantity": 1}],
        )
        self.assertEqual(order.order_items.count(), 1)

    def test_dish_without_a_photo_shows_its_ingredients_photo(self):
        set_inventory_photo(item=self.beef, upload=photo((200, 30, 30)), actor=self.owner)
        self.assertEqual(self.public_dish()["image_url"], "")

        self.link(self.beef)
        self.beef.refresh_from_db()
        url = self.public_dish()["image_url"]
        self.assertIn(f"?v=i{self.beef.pk}-", url)
        self.client.defaults.pop("HTTP_AUTHORIZATION")
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(bytes(response.content), bytes(self.beef.photo.data))

        # The dish's own photo wins.
        set_item_photo(item=self.dish, upload=photo((20, 20, 200)))
        self.dish.refresh_from_db()
        url = self.public_dish()["image_url"]
        self.assertNotIn("v=i", url)
        self.assertEqual(bytes(self.client.get(url).content), bytes(self.dish.photo.data))
