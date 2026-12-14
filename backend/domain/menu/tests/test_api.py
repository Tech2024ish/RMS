from decimal import Decimal

from django.test import TestCase
from django.utils import timezone
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.menu.models import MenuCategory, MenuItem
from domain.restaurants.models import Restaurant


class MenuAPITests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.other = User.objects.create_user("other@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Owner Cafe")
        self.category = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        self.item = MenuItem.objects.create(
            category=self.category, name="Burger", price=Decimal("10.00")
        )

    def authenticate(self, user):
        self.client.defaults["HTTP_AUTHORIZATION"] = (
            f"Bearer {RefreshToken.for_user(user).access_token}"
        )

    def test_owner_can_crud_categories_and_items(self):
        self.authenticate(self.owner)
        category = self.client.post(
            "/api/v1/menu/categories/",
            {"restaurant": self.restaurant.id, "name": "Drinks", "position": 1},
        )
        self.assertEqual(category.status_code, 201)
        item = self.client.post(
            "/api/v1/menu/items/", {"category": self.category.id, "name": "Pasta", "price": "12.50"}
        )
        self.assertEqual(item.status_code, 201)
        self.assertEqual(
            self.client.get(f"/api/v1/menu/categories/{self.category.id}/").status_code, 200
        )
        self.assertEqual(
            self.client.patch(
                f"/api/v1/menu/items/{self.item.id}/",
                {"price": "11.00"},
                content_type="application/json",
            ).status_code,
            200,
        )
        self.assertEqual(self.client.delete(f"/api/v1/menu/items/{self.item.id}/").status_code, 204)

    def test_other_user_cannot_create_or_manage_menu_data(self):
        self.authenticate(self.other)
        self.assertEqual(
            self.client.post(
                "/api/v1/menu/categories/", {"restaurant": self.restaurant.id, "name": "Hijack"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                "/api/v1/menu/items/",
                {"category": self.category.id, "name": "Hijack", "price": "1.00"},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/v1/menu/categories/{self.category.id}/",
                {"name": "Hijack"},
                content_type="application/json",
            ).status_code,
            404,
        )
        self.assertEqual(self.client.delete(f"/api/v1/menu/items/{self.item.id}/").status_code, 404)

    def test_invalid_menu_data_and_filtering(self):
        self.authenticate(self.owner)
        self.assertEqual(
            self.client.post(
                "/api/v1/menu/items/",
                {"category": self.category.id, "name": "Bad", "price": "-1.00"},
            ).status_code,
            400,
        )
        self.item.is_available = False
        self.item.save()
        response = self.client.get(
            f"/api/v1/menu/items/?restaurant={self.restaurant.id}&available=false&search=Burg"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["count"], 1)

    def test_public_menu_lists_sold_out_dishes_but_not_hidden_ones(self):
        hidden_category = MenuCategory.objects.create(
            restaurant=self.restaurant, name="Hidden", is_active=False
        )
        MenuItem.objects.create(category=hidden_category, name="Hidden item", price=Decimal("1.00"))
        unavailable = MenuItem.objects.create(
            category=self.category, name="Sold out", price=Decimal("2.00"), is_available=False
        )
        hidden = MenuItem.objects.create(
            category=self.category,
            name="Hidden by admin",
            price=Decimal("2.00"),
            hidden_by_admin_at=timezone.now(),
        )
        response = self.client.get(f"/api/v1/restaurants/{self.restaurant.id}/menu/")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertNotIn("owner", body)
        self.assertEqual(len(body["categories"]), 1)
        items = {item["name"]: item for item in body["categories"][0]["items"]}
        self.assertFalse(items[unavailable.name]["is_available"])
        self.assertTrue(items["Burger"]["is_available"])
        self.assertNotIn(hidden.name, items)
