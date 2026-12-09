from datetime import date, timedelta
from decimal import Decimal

from django.test import TestCase
from rest_framework_simplejwt.tokens import RefreshToken

from domain.audit.models import AuditEvent
from domain.identity.models import User
from domain.menu.models import MenuCategory, MenuItem
from domain.orders.models import Order
from domain.reservations.models import Reservation
from domain.restaurants.models import Restaurant, RestaurantMembership, RestaurantTable

TOMORROW = date.today() + timedelta(days=1)


def bearer(user):
    return {"HTTP_AUTHORIZATION": f"Bearer {RefreshToken.for_user(user).access_token}"}


class CustomerApiTestCase(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.staff = User.objects.create_user("staff@example.com", "Secure-password-123")
        self.guest = User.objects.create_user(
            "guest@example.com", "Secure-password-123", first_name="Aline", last_name="Uwera"
        )
        self.other_guest = User.objects.create_user("other@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Open Grill")
        self.closed = Restaurant.objects.create(owner=self.owner, name="Closed", is_active=False)
        RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=self.staff, role=RestaurantMembership.Role.STAFF
        )
        self.small = RestaurantTable.objects.create(
            restaurant=self.restaurant, table_number=1, capacity=2
        )
        self.large = RestaurantTable.objects.create(
            restaurant=self.restaurant, table_number=2, capacity=6
        )
        category = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        self.dish = MenuItem.objects.create(category=category, name="Brochette", price="12.50")
        self.hidden = MenuItem.objects.create(
            category=category, name="Off menu", price="9.00", is_available=False
        )

    def book(self, user=None, **overrides):
        body = {
            "restaurant_id": self.restaurant.id,
            "reservation_date": TOMORROW.isoformat(),
            "start_time": "19:00",
            "party_size": 2,
        }
        body.update(overrides)
        return self.client.post(
            "/api/v1/me/reservations/",
            body,
            content_type="application/json",
            **bearer(user or self.guest),
        )


class PublicEndpointTests(CustomerApiTestCase):
    def test_lists_only_active_restaurants_without_authentication(self):
        response = self.client.get("/api/v1/public/restaurants/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([r["name"] for r in response.json()["results"]], ["Open Grill"])
        self.assertNotIn("owner", response.json()["results"][0])

    def test_availability_reflects_bookings_and_party_size(self):
        url = f"/api/v1/public/restaurants/{self.restaurant.id}/availability/"
        query = {"date": TOMORROW.isoformat(), "party_size": 2}
        slots = {s["time"]: s["available"] for s in self.client.get(url, query).json()["slots"]}
        self.assertTrue(slots["19:00"])
        # Both tables taken 19:00–21:00 → 19:00 and the overlapping 20:30 slot are full.
        self.book(start_time="19:00")
        self.book(user=self.other_guest, start_time="19:00")
        slots = {s["time"]: s["available"] for s in self.client.get(url, query).json()["slots"]}
        self.assertFalse(slots["19:00"])
        self.assertFalse(slots["20:30"])
        self.assertTrue(slots["21:00"])
        too_big = self.client.get(url, {"date": TOMORROW.isoformat(), "party_size": 10})
        self.assertFalse(any(s["available"] for s in too_big.json()["slots"]))

    def test_past_dates_have_no_availability_and_bad_queries_are_rejected(self):
        url = f"/api/v1/public/restaurants/{self.restaurant.id}/availability/"
        past = self.client.get(url, {"date": "2020-01-01", "party_size": 2}).json()["slots"]
        self.assertFalse(any(s["available"] for s in past))
        self.assertEqual(self.client.get(url, {"date": "nope", "party_size": 2}).status_code, 400)
        closed = f"/api/v1/public/restaurants/{self.closed.id}/availability/"
        self.assertEqual(
            self.client.get(closed, {"date": TOMORROW, "party_size": 2}).status_code, 404
        )


class CustomerBookingTests(CustomerApiTestCase):
    def test_booking_picks_smallest_fitting_table_and_is_visible_to_staff(self):
        response = self.book(notes="Birthday")
        self.assertEqual(response.status_code, 201, response.content)
        data = response.json()
        self.assertEqual(data["status"], "pending")
        self.assertEqual(data["table_number"], 1)
        self.assertEqual(data["end_time"], "21:00:00")
        self.assertEqual(data["restaurant_name"], "Open Grill")
        reservation = Reservation.objects.get(pk=data["id"])
        self.assertEqual(reservation.customer, self.guest)
        staff_view = self.client.get(
            f"/api/v1/restaurants/{self.restaurant.id}/reservations/", **bearer(self.staff)
        ).json()["results"][0]
        self.assertEqual(
            staff_view["customer"], {"email": "guest@example.com", "name": "Aline Uwera"}
        )
        self.assertTrue(
            AuditEvent.objects.filter(action="reservation_created", actor=self.guest).exists()
        )

    def test_falls_back_to_next_table_then_reports_full(self):
        self.assertEqual(self.book().json()["table_number"], 1)
        self.assertEqual(self.book(user=self.other_guest).json()["table_number"], 2)
        full = self.book()
        self.assertEqual(full.status_code, 409)
        self.assertIn("No table is free", full.json()["detail"])

    def test_rejects_past_times_inactive_restaurants_and_late_starts(self):
        self.assertEqual(self.book(reservation_date="2020-01-01").status_code, 400)
        self.assertEqual(self.book(restaurant_id=self.closed.id).status_code, 400)
        self.assertEqual(self.book(start_time="23:00").status_code, 400)
        self.assertEqual(self.book(party_size=0).status_code, 400)
        self.assertEqual(Reservation.objects.count(), 0)

    def test_requires_authentication(self):
        response = self.client.post("/api/v1/me/reservations/", {}, content_type="application/json")
        self.assertEqual(response.status_code, 401)

    def test_customers_see_and_cancel_only_their_own_bookings(self):
        mine = self.book().json()["id"]
        theirs = self.book(user=self.other_guest).json()["id"]
        listed = self.client.get("/api/v1/me/reservations/", **bearer(self.guest)).json()
        self.assertEqual([r["id"] for r in listed["results"]], [mine])
        foreign = self.client.delete(f"/api/v1/me/reservations/{theirs}/", **bearer(self.guest))
        self.assertEqual(foreign.status_code, 404)
        self.assertEqual(
            self.client.delete(
                f"/api/v1/me/reservations/{mine}/", **bearer(self.guest)
            ).status_code,
            204,
        )
        self.assertEqual(Reservation.objects.get(pk=mine).status, "cancelled")
        again = self.client.delete(f"/api/v1/me/reservations/{mine}/", **bearer(self.guest))
        self.assertEqual(again.status_code, 400)
        # The freed table can be booked again.
        self.assertEqual(self.book().status_code, 201)


class CustomerOrderTests(CustomerApiTestCase):
    def order(self, user=None, **overrides):
        body = {
            "restaurant_id": self.restaurant.id,
            "items": [{"menu_item_id": self.dish.id, "quantity": 2}],
        }
        body.update(overrides)
        return self.client.post(
            "/api/v1/me/orders/",
            body,
            content_type="application/json",
            **bearer(user or self.guest),
        )

    def test_order_uses_server_prices_and_reaches_the_restaurant_queue(self):
        response = self.order(notes="Pickup at 18:00", total="0.01")
        self.assertEqual(response.status_code, 201, response.content)
        data = response.json()
        self.assertEqual(data["status"], "pending")
        self.assertEqual(Decimal(data["total"]), Decimal("25.00"))
        self.assertEqual(data["restaurant_name"], "Open Grill")
        self.assertEqual(data["customer_id"], self.guest.id)
        queue = self.client.get(
            f"/api/v1/restaurants/{self.restaurant.id}/orders/", **bearer(self.staff)
        ).json()["results"]
        self.assertEqual(queue[0]["id"], data["id"])
        self.assertEqual(queue[0]["customer"]["email"], "guest@example.com")

    def test_rejects_unavailable_foreign_or_empty_items_and_closed_restaurants(self):
        self.assertEqual(
            self.order(items=[{"menu_item_id": self.hidden.id, "quantity": 1}]).status_code, 400
        )
        self.assertEqual(self.order(items=[]).status_code, 400)
        self.assertEqual(self.order(restaurant_id=self.closed.id).status_code, 400)
        self.assertEqual(Order.objects.count(), 0)

    def test_reservation_link_must_be_the_customers_own(self):
        theirs = self.book(user=self.other_guest).json()["id"]
        self.assertEqual(self.order(reservation_id=theirs).status_code, 400)
        mine = self.book().json()["id"]
        linked = self.order(reservation_id=mine)
        self.assertEqual(linked.status_code, 201)
        self.assertEqual(linked.json()["reservation_id"], mine)

    def test_customers_see_only_their_own_orders(self):
        mine = self.order().json()["id"]
        theirs = self.order(user=self.other_guest).json()["id"]
        listed = self.client.get("/api/v1/me/orders/", **bearer(self.guest)).json()["results"]
        self.assertEqual([o["id"] for o in listed], [mine])
        self.assertEqual(
            self.client.get(f"/api/v1/me/orders/{theirs}/", **bearer(self.guest)).status_code, 404
        )
        self.assertEqual(
            self.client.get(f"/api/v1/me/orders/{mine}/", **bearer(self.guest)).status_code, 200
        )

    def test_customer_cannot_reach_restaurant_management_endpoints(self):
        self.order()
        for url in (
            f"/api/v1/restaurants/{self.restaurant.id}/orders/",
            f"/api/v1/restaurants/{self.restaurant.id}/reservations/",
            f"/api/v1/restaurants/{self.restaurant.id}/tables/",
        ):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url, **bearer(self.guest)).status_code, 404)
