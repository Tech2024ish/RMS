from django.test import TestCase
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.orders.models import Order
from domain.payments.models import Payment
from domain.restaurants.models import Restaurant, RestaurantMembership


def bearer(user):
    return {"HTTP_AUTHORIZATION": f"Bearer {RefreshToken.for_user(user).access_token}"}


class ActivityTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.staff = User.objects.create_user("staff@example.com", "Secure-password-123")
        self.outsider = User.objects.create_user("out@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Grill")
        RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=self.staff, role=RestaurantMembership.Role.STAFF
        )
        self.url = f"/api/v1/restaurants/{self.restaurant.id}/activity/"

    def test_fingerprint_changes_when_an_order_arrives(self):
        before = self.client.get(self.url, **bearer(self.owner)).json()
        self.assertEqual(before["orders"], {"count": 0, "latest": None})
        Order.objects.create(restaurant=self.restaurant)
        after = self.client.get(self.url, **bearer(self.owner)).json()
        self.assertEqual(after["orders"]["count"], 1)
        self.assertIsNotNone(after["orders"]["latest"])
        self.assertEqual(after["pending_orders"], 1)
        self.assertEqual(after["payments"], {"count": 0, "latest": None})

    def test_staff_see_activity_without_payments(self):
        response = self.client.get(self.url, **bearer(self.staff))
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["payments"])

    def test_outsiders_get_404(self):
        self.assertEqual(self.client.get(self.url, **bearer(self.outsider)).status_code, 404)
        self.assertEqual(self.client.get(self.url).status_code, 401)


class RestaurantPaymentsTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.staff = User.objects.create_user("staff@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Grill")
        RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=self.staff, role=RestaurantMembership.Role.STAFF
        )
        other = Restaurant.objects.create(owner=self.owner, name="Other")
        for restaurant in (self.restaurant, other):
            order = Order.objects.create(restaurant=restaurant, total="10.00")
            Payment.objects.create(
                order=order,
                restaurant=restaurant,
                amount="4.00",
                payment_method="cash",
                idempotency_key="8f0c4c34-5e7c-4c35-9d36-0c3c8a1b9d10",
                recorded_by=self.owner,
            )
        self.url = f"/api/v1/restaurants/{self.restaurant.id}/payments/"

    def test_lists_only_this_restaurants_payments(self):
        body = self.client.get(self.url, **bearer(self.owner)).json()
        self.assertEqual(body["count"], 1)
        self.assertEqual(body["results"][0]["amount"], "4.00")

    def test_staff_cannot_list_payments(self):
        self.assertEqual(self.client.get(self.url, **bearer(self.staff)).status_code, 404)
