from io import BytesIO

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from PIL import Image
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.menu.models import MenuCategory, MenuItem, MenuItemPhoto
from domain.restaurants.models import Restaurant, RestaurantMembership


def photo(fmt="JPEG", size=(2000, 1500)):
    out = BytesIO()
    Image.new("RGB", size, (30, 120, 60)).save(out, fmt)
    return SimpleUploadedFile(f"dish.{fmt.lower()}", out.getvalue())


class MenuItemPhotoTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Garden")
        category = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        self.item = MenuItem.objects.create(category=category, name="Isombe", price="9.00")
        self.url = f"/api/v1/menu/items/{self.item.pk}/photo/"
        self.login(self.owner)

    def login(self, user):
        token = RefreshToken.for_user(user).access_token
        self.client.defaults["HTTP_AUTHORIZATION"] = f"Bearer {token}"

    def upload(self, file):
        return self.client.post(self.url, {"image": file}, format="multipart")

    def test_upload_resizes_and_shows_on_the_owner_and_public_menus(self):
        response = self.upload(photo())

        self.assertEqual(response.status_code, 200, response.content)
        image_url = response.json()["image_url"]
        self.assertTrue(image_url.startswith(f"/api/v1/public/menu-items/{self.item.pk}/photo/?v="))
        stored = MenuItemPhoto.objects.get(item=self.item)
        self.assertEqual((stored.width, stored.height), (1200, 900))

        served = self.client.get(image_url)
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served["Content-Type"], "image/jpeg")

        listed = self.client.get(f"/api/v1/menu/items/{self.item.pk}/").json()
        self.assertEqual(listed["image_url"], image_url)
        menu = self.client.get(f"/api/v1/restaurants/{self.restaurant.pk}/menu/").json()
        self.assertEqual(menu["categories"][0]["items"][0]["image_url"], image_url)

    def test_editing_the_dish_keeps_its_photo(self):
        image_url = self.upload(photo()).json()["image_url"]

        response = self.client.patch(
            f"/api/v1/menu/items/{self.item.pk}/",
            {"price": "10.00"},
            content_type="application/json",
        )

        self.assertEqual(response.json()["image_url"], image_url)

    def test_delete_removes_the_photo(self):
        self.upload(photo())

        response = self.client.delete(self.url)

        self.assertEqual(response.json()["image_url"], "")
        self.assertFalse(MenuItemPhoto.objects.exists())
        self.assertEqual(
            self.client.get(f"/api/v1/public/menu-items/{self.item.pk}/photo/").status_code, 404
        )

    def test_files_that_are_not_photos_are_refused(self):
        response = self.upload(SimpleUploadedFile("dish.jpg", b"definitely not a photo"))
        self.assertEqual(response.status_code, 400)
        self.assertIn("image", response.json())
        self.assertEqual(self.client.post(self.url, {}).status_code, 400)
        self.assertFalse(MenuItemPhoto.objects.exists())

    def test_only_the_owner_can_change_the_photo(self):
        manager = User.objects.create_user("manager@example.com", "Secure-password-123")
        RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=manager, role=RestaurantMembership.Role.MANAGER
        )
        self.login(manager)

        self.assertIn(self.upload(photo()).status_code, (403, 404))
        self.assertFalse(MenuItemPhoto.objects.exists())
