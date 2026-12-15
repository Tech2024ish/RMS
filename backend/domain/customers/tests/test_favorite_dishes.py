from django.test import TestCase
from django.utils import timezone
from rest_framework_simplejwt.tokens import RefreshToken

from domain.customers.models import FavoriteDish
from domain.identity.models import User
from domain.menu.models import MenuCategory, MenuItem
from domain.orders.services import create_order
from domain.restaurants.models import Restaurant


class FavoriteDishTests(TestCase):
    def setUp(self):
        owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.guest = User.objects.create_user("guest@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(
            owner=owner, name="Garden", review_state=Restaurant.ReviewState.APPROVED
        )
        category = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        self.dish = MenuItem.objects.create(category=category, name="Isombe", price="9.00")
        self.sold_out = MenuItem.objects.create(
            category=category, name="Sambaza", price="8.00", is_available=False
        )
        token = RefreshToken.for_user(self.guest).access_token
        self.client.defaults["HTTP_AUTHORIZATION"] = f"Bearer {token}"

    def favorites(self):
        return self.client.get("/api/v1/me/favorites/").json()

    def test_guest_saves_and_removes_dishes_including_sold_out_ones(self):
        for dish in (self.dish, self.sold_out):
            response = self.client.put(f"/api/v1/me/favorite-dishes/{dish.pk}/")
            self.assertEqual(response.status_code, 204)
        # Saving twice keeps one favourite.
        self.client.put(f"/api/v1/me/favorite-dishes/{self.dish.pk}/")
        self.assertEqual(
            sorted(self.favorites()["dish_ids"]), sorted([self.dish.pk, self.sold_out.pk])
        )
        self.assertEqual(self.favorites()["restaurant_ids"], [])

        self.assertEqual(
            self.client.delete(f"/api/v1/me/favorite-dishes/{self.dish.pk}/").status_code, 204
        )
        self.assertEqual(self.favorites()["dish_ids"], [self.sold_out.pk])

    def test_favourites_list_saved_dishes_with_their_restaurant(self):
        self.client.put(f"/api/v1/me/favorite-dishes/{self.dish.pk}/")
        self.client.put(f"/api/v1/me/favorite-dishes/{self.sold_out.pk}/")
        dishes = self.favorites()["dishes"]
        # Newest first; sold-out dishes stay listed.
        self.assertEqual([d["name"] for d in dishes], ["Sambaza", "Isombe"])
        self.assertEqual(
            dishes[0],
            {
                "id": self.sold_out.pk,
                "name": "Sambaza",
                "description": "",
                "price": "8.00",
                "is_available": False,
                "image_url": "",
                "restaurant_id": self.restaurant.pk,
                "restaurant_name": "Garden",
                "currency": self.restaurant.currency,
            },
        )
        # A dish hidden by RMS after it was saved drops off the list.
        self.dish.hidden_by_admin_at = timezone.now()
        self.dish.save()
        data = self.favorites()
        self.assertEqual(data["dish_ids"], [self.sold_out.pk])
        self.assertEqual([d["id"] for d in data["dishes"]], [self.sold_out.pk])

    def test_dishes_guests_cannot_see_cannot_be_saved(self):
        self.dish.hidden_by_admin_at = timezone.now()
        self.dish.save()
        self.assertEqual(
            self.client.put(f"/api/v1/me/favorite-dishes/{self.dish.pk}/").status_code, 404
        )
        self.assertEqual(self.client.put("/api/v1/me/favorite-dishes/99999/").status_code, 404)
        self.assertFalse(FavoriteDish.objects.exists())

    def test_signing_in_is_required(self):
        self.client.defaults.pop("HTTP_AUTHORIZATION")
        self.assertEqual(
            self.client.put(f"/api/v1/me/favorite-dishes/{self.dish.pk}/").status_code, 401
        )

    def test_hidden_and_sold_out_dishes_cannot_be_ordered(self):
        from rest_framework.exceptions import ValidationError

        self.dish.hidden_by_admin_at = timezone.now()
        self.dish.save()
        for dish in (self.dish, self.sold_out):
            with self.subTest(dish=dish.name), self.assertRaises(ValidationError):
                create_order(
                    restaurant=self.restaurant,
                    actor=self.guest,
                    items=[{"menu_item_id": dish.pk, "quantity": 1}],
                )
