from io import BytesIO
from unittest import mock

from common import remote_images
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from PIL import Image
from rest_framework_simplejwt.tokens import RefreshToken

from domain.audit.models import AuditEvent
from domain.identity.models import User
from domain.inventory.models import InventoryItem, InventoryItemPhoto
from domain.menu.models import MenuCategory, MenuItem, MenuItemPhoto
from domain.restaurants.models import Restaurant, RestaurantMembership


def image_bytes(fmt="PNG", size=(1600, 1000)):
    out = BytesIO()
    Image.new("RGB", size, (200, 120, 40)).save(out, fmt)
    return out.getvalue()


def photo():
    return SimpleUploadedFile("stock.png", image_bytes())


class InventoryItemPhotoTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.manager = User.objects.create_user("manager@example.com", "Secure-password-123")
        self.staff = User.objects.create_user("staff@example.com", "Secure-password-123")
        self.outsider = User.objects.create_user("outsider@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Garden")
        RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=self.manager, role=RestaurantMembership.Role.MANAGER
        )
        RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=self.staff, role=RestaurantMembership.Role.STAFF
        )
        self.item = InventoryItem.objects.create(restaurant=self.restaurant, name="Beef", unit="kg")
        self.url = f"/api/v1/restaurants/{self.restaurant.pk}/inventory/items/{self.item.pk}/photo/"
        self.login(self.owner)

    def login(self, user):
        token = RefreshToken.for_user(user).access_token
        self.client.defaults["HTTP_AUTHORIZATION"] = f"Bearer {token}"

    def test_owner_uploads_a_photo_the_team_can_see(self):
        response = self.client.post(self.url, {"image": photo()}, format="multipart")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(response.json()["image_url"].startswith(self.url + "?v="))
        stored = InventoryItemPhoto.objects.get(item=self.item)
        self.assertEqual((stored.width, stored.height), (1200, 750))
        self.assertTrue(
            AuditEvent.objects.filter(
                action=AuditEvent.Action.INVENTORY_ITEM_UPDATED,
                metadata__changes__photo__to=True,
            ).exists()
        )
        listed = self.client.get(
            f"/api/v1/restaurants/{self.restaurant.pk}/inventory/items/"
        ).json()["results"][0]
        self.assertEqual(listed["image_url"], response.json()["image_url"])

        self.login(self.staff)
        served = self.client.get(self.url)
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served["Content-Type"], "image/jpeg")
        self.assertIn("private", served["Cache-Control"])

    def test_manager_can_change_it_but_staff_and_outsiders_cannot(self):
        self.login(self.manager)
        self.assertEqual(self.client.post(self.url, {"image": photo()}).status_code, 200)

        self.login(self.staff)
        self.assertEqual(self.client.post(self.url, {"image": photo()}).status_code, 404)
        self.assertEqual(self.client.delete(self.url).status_code, 404)

        self.login(self.outsider)
        self.assertEqual(self.client.get(self.url).status_code, 404)

        self.client.defaults.pop("HTTP_AUTHORIZATION")
        self.assertEqual(self.client.get(self.url).status_code, 401)

    def test_remove_photo(self):
        self.client.post(self.url, {"image": photo()})

        response = self.client.delete(self.url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["image_url"], "")
        self.assertFalse(InventoryItemPhoto.objects.exists())
        self.assertEqual(self.client.get(self.url).status_code, 404)

    def test_photo_from_a_link_is_downloaded_and_stored(self):
        with mock.patch.object(
            remote_images, "_get", return_value=(200, None, image_bytes("JPEG"))
        ) as get:
            response = self.client.post(
                self.url, {"url": "https://example.com/beef.jpg"}, content_type="application/json"
            )

        self.assertEqual(response.status_code, 200, response.content)
        get.assert_called_once_with("https://example.com/beef.jpg")
        self.assertTrue(InventoryItemPhoto.objects.filter(item=self.item).exists())

    def test_a_link_that_is_not_a_photo_is_refused(self):
        with mock.patch.object(remote_images, "_get", return_value=(200, None, b"<html>")):
            response = self.client.post(
                self.url, {"url": "https://example.com/page"}, content_type="application/json"
            )

        self.assertEqual(response.status_code, 400)
        self.assertIn("image", response.json())
        self.assertFalse(InventoryItemPhoto.objects.exists())

    def test_nothing_sent_is_refused(self):
        response = self.client.post(self.url, {}, content_type="application/json")
        self.assertEqual(response.status_code, 400)


class DishPhotoFromLinkTests(TestCase):
    def test_owner_can_set_a_dish_photo_from_a_link(self):
        owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        restaurant = Restaurant.objects.create(owner=owner, name="Garden")
        category = MenuCategory.objects.create(restaurant=restaurant, name="Mains")
        item = MenuItem.objects.create(category=category, name="Isombe", price="9.00")
        token = RefreshToken.for_user(owner).access_token
        self.client.defaults["HTTP_AUTHORIZATION"] = f"Bearer {token}"

        with mock.patch.object(remote_images, "_get", return_value=(200, None, image_bytes())):
            response = self.client.post(
                f"/api/v1/menu/items/{item.pk}/photo/",
                {"url": "https://example.com/isombe.png"},
                content_type="application/json",
            )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(response.json()["image_url"])
        self.assertTrue(MenuItemPhoto.objects.filter(item=item).exists())


class DownloadPhotoSafetyTests(TestCase):
    def assert_refused(self, url):
        with self.assertRaises(remote_images.ValidationError):
            remote_images.download_photo(url)

    def test_only_public_web_links_are_fetched(self):
        for url in [
            "",
            "ftp://example.com/a.jpg",
            "file:///etc/passwd",
            "https://user:pw@example.com/a.jpg",
            "https://example.com:8443/a.jpg",
            "http://127.0.0.1/a.jpg",
            "http://localhost/a.jpg",
            "http://10.0.0.5/a.jpg",
            "http://169.254.169.254/latest/meta-data/",
            "http://[::1]/a.jpg",
        ]:
            with self.subTest(url=url):
                self.assert_refused(url)

    def test_redirects_are_followed_a_few_times_and_each_is_checked(self):
        replies = iter(
            [(302, "/next.jpg", b""), (301, "http://127.0.0.1/secret", b""), (200, None, b"x")]
        )
        real_parse = remote_images._parse

        def fake_get(url):
            real_parse(url)
            if "127.0.0.1" in url:
                remote_images._public_address("127.0.0.1", 80)
            return next(replies)

        with mock.patch.object(remote_images, "_get", side_effect=fake_get):
            self.assert_refused("https://example.com/a.jpg")

        with mock.patch.object(remote_images, "_get", return_value=(302, "/again", b"")):
            self.assert_refused("https://example.com/loop.jpg")

    def test_large_downloads_are_refused(self):
        too_big = b"x" * (remote_images.MAX_UPLOAD_BYTES + 1)
        with mock.patch.object(remote_images, "_get", return_value=(200, None, too_big)):
            self.assert_refused("https://example.com/huge.jpg")
