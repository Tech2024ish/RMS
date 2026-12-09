import uuid
from datetime import date, timedelta

from django.core import mail
from django.test import TestCase
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.menu.models import MenuCategory, MenuItem
from domain.orders.models import Order
from domain.payments.models import Payment
from domain.reservations.models import Reservation
from domain.restaurants.models import OpeningHours, Restaurant, RestaurantTable

PASSWORD = "Secure-password-123"
# A Monday at least a week ahead, so weekday rules are predictable.
MONDAY = date.today() + timedelta(days=7 - date.today().weekday() + 7)


def bearer(user):
    return {"HTTP_AUTHORIZATION": f"Bearer {RefreshToken.for_user(user).access_token}"}


class FeatureTestCase(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", PASSWORD)
        self.guest = User.objects.create_user("guest@example.com", PASSWORD, first_name="Aline")
        self.restaurant = Restaurant.objects.create(
            owner=self.owner, name="Grill", cuisine="Rwandan"
        )
        self.table = RestaurantTable.objects.create(
            restaurant=self.restaurant, table_number=1, capacity=4
        )
        category = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        self.dish = MenuItem.objects.create(category=category, name="Brochette", price="10.00")

    def call(self, method, path, body=None, user=None):
        kwargs = bearer(user) if user else {}
        return getattr(self.client, method)(
            path, body or {}, content_type="application/json", **kwargs
        )

    def book(self, start="19:00", day=MONDAY, user=None):
        return self.call(
            "post",
            "/api/v1/me/reservations/",
            {
                "restaurant_id": self.restaurant.id,
                "reservation_date": day.isoformat(),
                "start_time": start,
                "party_size": 2,
            },
            user or self.guest,
        )

    def order(self, user=None):
        return self.call(
            "post",
            "/api/v1/me/orders/",
            {
                "restaurant_id": self.restaurant.id,
                "items": [{"menu_item_id": self.dish.id, "quantity": 1}],
            },
            user or self.guest,
        )


class ListingAndHoursTests(FeatureTestCase):
    def test_owner_edits_listing_and_hours_and_guests_see_them(self):
        detail = f"/api/v1/restaurants/{self.restaurant.id}/"
        response = self.call(
            "patch",
            detail,
            {"price_level": 3, "tags": ["Grill", "grill ", "Family"], "currency": "rwf"},
            self.owner,
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["tags"], ["Family", "Grill"])
        self.assertEqual(response.json()["currency"], "RWF")
        hours = self.call(
            "put",
            f"{detail}opening-hours/",
            {"days": [{"weekday": 0, "opens_at": "12:00", "closes_at": "15:00"}]},
            self.owner,
        )
        self.assertEqual(hours.status_code, 200, hours.content)
        public = self.client.get(f"/api/v1/public/restaurants/{self.restaurant.id}/").json()
        self.assertEqual(public["price_level"], 3)
        self.assertEqual(public["opening_hours"][0]["opens_at"], "12:00:00")
        self.assertIsNone(public["rating"])

    def test_bad_hours_are_refused(self):
        response = self.call(
            "put",
            f"/api/v1/restaurants/{self.restaurant.id}/opening-hours/",
            {"days": [{"weekday": 0, "opens_at": "15:00", "closes_at": "12:00"}]},
            self.owner,
        )
        self.assertEqual(response.status_code, 400)

    def test_availability_follows_opening_hours(self):
        OpeningHours.objects.create(
            restaurant=self.restaurant, weekday=0, opens_at="12:00", closes_at="15:00"
        )
        url = f"/api/v1/public/restaurants/{self.restaurant.id}/availability/"
        monday = self.client.get(url, {"date": MONDAY.isoformat(), "party_size": 2}).json()
        self.assertEqual(
            [s["time"] for s in monday["slots"]], ["12:00", "12:30", "13:00", "13:30", "14:00"]
        )
        tuesday = MONDAY + timedelta(days=1)
        closed = self.client.get(url, {"date": tuesday.isoformat(), "party_size": 2}).json()
        self.assertEqual(closed["slots"], [])
        self.assertEqual(self.book("19:00").status_code, 400)
        self.assertEqual(self.book("12:30").status_code, 201)

    def test_unapproved_or_paused_restaurants_are_hidden(self):
        self.restaurant.review_state = Restaurant.ReviewState.PENDING_REVIEW
        self.restaurant.save()
        listed = self.client.get("/api/v1/public/restaurants/").json()["results"]
        self.assertEqual(listed, [])
        self.assertEqual(self.book().status_code, 400)


class ServiceRuleTests(FeatureTestCase):
    def test_auto_confirm_and_sitting_length(self):
        self.restaurant.auto_confirm_reservations = True
        self.restaurant.booking_duration_minutes = 90
        self.restaurant.save()
        booking = self.book().json()
        self.assertEqual(booking["status"], "confirmed")
        self.assertEqual(booking["end_time"], "20:30:00")

    def test_switching_off_bookings_or_orders(self):
        self.restaurant.accepts_reservations = False
        self.restaurant.accepts_online_orders = False
        self.restaurant.save()
        self.assertEqual(self.book().status_code, 400)
        self.assertEqual(self.order().status_code, 400)


class CustomerChangesTests(FeatureTestCase):
    def test_guest_moves_a_booking_and_a_confirmed_one_needs_confirming_again(self):
        booking = self.book().json()
        Reservation.objects.filter(pk=booking["id"]).update(status="confirmed")
        url = f"/api/v1/me/reservations/{booking['id']}/"
        moved = self.call("patch", url, {"start_time": "20:00", "party_size": 3}, self.guest)
        self.assertEqual(moved.status_code, 200, moved.content)
        self.assertEqual(moved.json()["start_time"], "20:00:00")
        self.assertEqual(moved.json()["status"], "pending")
        free = self.client.get(
            f"{url}availability/",
            {"date": MONDAY.isoformat(), "party_size": 3},
            **bearer(self.guest),
        ).json()
        self.assertTrue(next(s for s in free["slots"] if s["time"] == "20:00")["available"])

    def test_moving_into_a_taken_slot_is_refused(self):
        other = User.objects.create_user("other@example.com", PASSWORD)
        self.book("20:00", user=other)
        booking = self.book("17:00").json()
        moved = self.call(
            "patch",
            f"/api/v1/me/reservations/{booking['id']}/",
            {"start_time": "20:00"},
            self.guest,
        )
        self.assertEqual(moved.status_code, 409)

    def test_guest_withdraws_a_pending_order_only(self):
        order = self.order().json()
        url = f"/api/v1/me/orders/{order['id']}/"
        self.assertEqual(self.call("delete", url, user=self.guest).status_code, 204)
        self.assertEqual(Order.objects.get(pk=order["id"]).status, "cancelled")
        accepted = self.order().json()
        Order.objects.filter(pk=accepted["id"]).update(status="confirmed")
        refused = self.call("delete", f"/api/v1/me/orders/{accepted['id']}/", user=self.guest)
        self.assertEqual(refused.status_code, 400)


class FavoritesReviewsPaymentsTests(FeatureTestCase):
    def test_favorites(self):
        url = f"/api/v1/me/favorites/{self.restaurant.id}/"
        self.assertEqual(self.call("put", url, user=self.guest).status_code, 204)
        self.assertEqual(self.call("put", url, user=self.guest).status_code, 204)
        listed = self.client.get("/api/v1/me/favorites/", **bearer(self.guest)).json()
        self.assertEqual(listed["restaurant_ids"], [self.restaurant.id])
        self.assertEqual(self.call("delete", url, user=self.guest).status_code, 204)

    def test_reviews_need_a_completed_visit_and_update_the_rating(self):
        body = {"restaurant_id": self.restaurant.id, "rating": 4, "comment": "Great"}
        self.assertEqual(
            self.call("post", "/api/v1/me/reviews/", body, self.guest).status_code, 400
        )
        order = self.order().json()
        Order.objects.filter(pk=order["id"]).update(status="completed")
        mine = self.client.get("/api/v1/me/reviews/", **bearer(self.guest)).json()
        self.assertEqual(mine["reviewable_restaurant_ids"], [self.restaurant.id])
        self.assertEqual(
            self.call("post", "/api/v1/me/reviews/", body, self.guest).status_code, 201
        )
        again = self.call("post", "/api/v1/me/reviews/", {**body, "rating": 2}, self.guest)
        self.assertEqual(again.status_code, 201)
        public = self.client.get(f"/api/v1/public/restaurants/{self.restaurant.id}/").json()
        self.assertEqual((public["rating"], public["review_count"]), (2.0, 1))
        reviews = self.client.get(f"/api/v1/public/restaurants/{self.restaurant.id}/reviews/")
        self.assertEqual(reviews.json()["results"][0]["author"], "Aline")
        self.assertNotIn("guest@example.com", reviews.content.decode())
        review_id = again.json()["id"]
        deleted = self.call("delete", f"/api/v1/me/reviews/{review_id}/", user=self.guest)
        self.assertEqual(deleted.status_code, 204)

    def test_guest_sees_payments_on_their_orders_only(self):
        mine = Order.objects.create(restaurant=self.restaurant, customer=self.guest, total="10.00")
        theirs = Order.objects.create(restaurant=self.restaurant, total="10.00")
        for order in (mine, theirs):
            Payment.objects.create(
                order=order,
                restaurant=self.restaurant,
                amount="10.00",
                payment_method="cash",
                idempotency_key=uuid.uuid4(),
                recorded_by=self.owner,
            )
        rows = self.client.get("/api/v1/me/payments/", **bearer(self.guest)).json()["results"]
        self.assertEqual([r["order_id"] for r in rows], [mine.id])
        self.assertEqual(rows[0]["restaurant_name"], "Grill")


class NotificationTests(FeatureTestCase):
    def test_owner_hears_about_new_orders_and_guest_about_acceptance(self):
        with self.captureOnCommitCallbacks(execute=True):
            order = self.order().json()
        self.assertEqual(mail.outbox[-1].to, ["owner@example.com"])
        self.assertIn(f"/app/orders/{order['id']}", mail.outbox[-1].body)
        with self.captureOnCommitCallbacks(execute=True):
            self.call(
                "post",
                f"/api/v1/restaurants/{self.restaurant.id}/orders/{order['id']}/confirm/",
                user=self.owner,
            )
        self.assertEqual(mail.outbox[-1].to, ["guest@example.com"])
        self.assertIn("accepted", mail.outbox[-1].subject)

    def test_switched_off_notifications_are_not_sent(self):
        self.owner.preferences = {"notifications": {"orders": False}}
        self.owner.save()
        with self.captureOnCommitCallbacks(execute=True):
            self.order()
        self.assertEqual(mail.outbox, [])

    def test_preferences_endpoint(self):
        url = "/api/v1/auth/me/preferences/"
        self.assertTrue(
            self.client.get(url, **bearer(self.guest)).json()["notifications"]["orders"]
        )
        saved = self.call(
            "patch",
            url,
            {"cuisines": ["Thai", "Thai", "Rwandan"], "notifications": {"offers": True}},
            self.guest,
        ).json()
        self.assertEqual(saved["cuisines"], ["Rwandan", "Thai"])
        self.assertTrue(saved["notifications"]["offers"])
        self.assertTrue(saved["notifications"]["orders"])
