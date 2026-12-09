from datetime import date, time, timedelta

from django.test import TestCase
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.reservations.models import Reservation
from domain.restaurants.models import Restaurant, RestaurantTable


class ReservationDetailMethodTests(TestCase):
    """Regression: POST to a reservation detail route crashed with HTTP 500."""

    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Cafe")
        table = RestaurantTable.objects.create(
            restaurant=self.restaurant, table_number=1, capacity=4
        )
        self.reservation = Reservation.objects.create(
            restaurant=self.restaurant,
            table=table,
            customer=self.owner,
            reservation_date=date.today() + timedelta(days=3),
            start_time=time(18, 0),
            end_time=time(19, 0),
            party_size=2,
        )
        self.client.defaults["HTTP_AUTHORIZATION"] = (
            f"Bearer {RefreshToken.for_user(self.owner).access_token}"
        )
        self.url = (
            f"/api/v1/restaurants/{self.restaurant.id}/reservations/{self.reservation.id}/"
        )

    def test_unsupported_methods_return_405(self):
        for method in ("post", "put"):
            with self.subTest(method=method):
                response = getattr(self.client, method)(
                    self.url, {"party_size": 3}, content_type="application/json"
                )
                self.assertEqual(response.status_code, 405)
                self.assertEqual(response["Allow"], "GET, PATCH, DELETE, HEAD, OPTIONS")
        self.assertEqual(Reservation.objects.count(), 1)

    def test_supported_detail_methods_still_work(self):
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.assertEqual(
            self.client.patch(
                self.url, {"party_size": 3}, content_type="application/json"
            ).status_code,
            200,
        )
        self.assertEqual(self.client.delete(self.url).status_code, 204)
