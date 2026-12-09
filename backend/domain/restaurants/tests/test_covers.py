from io import BytesIO

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from PIL import Image
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.restaurants.models import Restaurant, RestaurantCover, RestaurantMembership


def photo(fmt="PNG", size=(2400, 1200), mode="RGB", name=None):
    out = BytesIO()
    Image.new(mode, size, (200, 80, 40, 255)[: len(mode)]).save(out, fmt)
    return SimpleUploadedFile(name or f"cover.{fmt.lower()}", out.getvalue())


class CoverUploadTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(
            owner=self.owner, name="Garden", image_url="https://example.com/old.jpg"
        )
        self.url = f"/api/v1/restaurants/{self.restaurant.pk}/cover/"
        self.login(self.owner)

    def login(self, user):
        token = RefreshToken.for_user(user).access_token
        self.client.defaults["HTTP_AUTHORIZATION"] = f"Bearer {token}"

    def upload(self, file):
        return self.client.post(self.url, {"image": file}, format="multipart")

    def test_upload_stores_a_resized_jpeg_and_reports_it_as_image_url(self):
        response = self.upload(photo("PNG", (2400, 1200), mode="RGBA"))

        self.assertEqual(response.status_code, 200, response.content)
        image_url = response.json()["image_url"]
        self.assertTrue(
            image_url.startswith(f"/api/v1/public/restaurants/{self.restaurant.pk}/cover/?v=")
        )
        cover = RestaurantCover.objects.get(restaurant=self.restaurant)
        self.assertEqual((cover.width, cover.height), (1600, 800))
        self.assertEqual(cover.content_type, "image/jpeg")

        served = self.client.get(image_url)
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served["Content-Type"], "image/jpeg")
        self.assertEqual(Image.open(BytesIO(served.content)).format, "JPEG")

        public = self.client.get(f"/api/v1/public/restaurants/{self.restaurant.pk}/").json()
        self.assertEqual(public["image_url"], image_url)

    def test_saving_the_profile_with_the_cover_url_keeps_the_upload(self):
        image_url = self.upload(photo()).json()["image_url"]

        response = self.client.patch(
            f"/api/v1/restaurants/{self.restaurant.pk}/",
            {"name": "Garden Bistro", "image_url": "http://localhost:8000" + image_url},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["image_url"], image_url)
        self.assertTrue(RestaurantCover.objects.filter(restaurant=self.restaurant).exists())

    def test_a_new_link_replaces_the_upload(self):
        self.upload(photo())

        response = self.client.patch(
            f"/api/v1/restaurants/{self.restaurant.pk}/",
            {"image_url": "https://example.com/new.jpg"},
            content_type="application/json",
        )

        self.assertEqual(response.json()["image_url"], "https://example.com/new.jpg")
        self.assertFalse(RestaurantCover.objects.filter(restaurant=self.restaurant).exists())

    def test_delete_removes_the_photo(self):
        self.upload(photo())

        response = self.client.delete(self.url)

        self.assertEqual(response.json()["image_url"], "")
        self.assertFalse(RestaurantCover.objects.exists())
        self.assertEqual(
            self.client.get(f"/api/v1/public/restaurants/{self.restaurant.pk}/cover/").status_code,
            404,
        )

    def test_files_that_are_not_photos_are_refused(self):
        for file in (
            SimpleUploadedFile("cover.jpg", b"not an image at all"),
            photo("GIF", name="cover.gif"),
        ):
            with self.subTest(file=file.name):
                response = self.upload(file)
                self.assertEqual(response.status_code, 400)
                self.assertIn("image", response.json())
        self.assertEqual(self.client.post(self.url, {}).status_code, 400)
        self.assertFalse(RestaurantCover.objects.exists())

    def test_only_the_owner_can_change_the_cover(self):
        manager = User.objects.create_user("manager@example.com", "Secure-password-123")
        RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=manager, role=RestaurantMembership.Role.MANAGER
        )
        self.login(manager)

        self.assertIn(self.upload(photo()).status_code, (403, 404))
        self.assertFalse(RestaurantCover.objects.exists())
