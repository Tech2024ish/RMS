"""Admin controls over restaurants, staff access, reviews and menus."""

import uuid
from datetime import date, timedelta

from django.core import mail
from django.test import TestCase
from django.utils import timezone

from domain.audit.models import AuditEvent
from domain.customers.models import FavoriteRestaurant, Review
from domain.identity.models import User
from domain.menu.models import MenuCategory, MenuItem
from domain.orders.models import Order
from domain.payments.models import Payment
from domain.reservations.models import Reservation
from domain.restaurants.models import Restaurant, RestaurantMembership, RestaurantTable

from .test_admin_api import PASSWORD, bearer


class ControlsTestCase(TestCase):
    def setUp(self):
        verified = {"email_verified_at": timezone.now()}
        self.admin = User.objects.create_user("admin@example.com", PASSWORD, is_staff=True)
        self.owner = User.objects.create_user("owner@example.com", PASSWORD, **verified)
        self.staff = User.objects.create_user("staff@example.com", PASSWORD, **verified)
        self.guest = User.objects.create_user("guest@example.com", PASSWORD, **verified)
        self.restaurant = Restaurant.objects.create(
            owner=self.owner, name="Grill", address="KN 1 St", phone="+250788000000"
        )
        self.membership = RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=self.staff, role=RestaurantMembership.Role.STAFF
        )
        self.category = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        self.dish = MenuItem.objects.create(category=self.category, name="Brochette", price="9.00")

    def call(self, method, path, body=None, user=None):
        user = self.admin if user is None else user
        return getattr(self.client, method)(
            f"/api/v1/{path}", body or {}, content_type="application/json", **bearer(user)
        )

    def public_names(self):
        rows = self.client.get("/api/v1/public/restaurants/").json()
        rows = rows["results"] if isinstance(rows, dict) else rows
        return [row["name"] for row in rows]


class RestaurantActivationTests(ControlsTestCase):
    def test_admin_deactivation_hides_it_and_only_an_admin_can_undo_it(self):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.call(
                "patch", f"admin/restaurants/{self.restaurant.id}/", {"is_active": False}
            )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["is_active"])
        self.assertTrue(response.json()["deactivated_by_admin"])
        self.assertNotIn("Grill", self.public_names())
        self.assertIn("deactivated", mail.outbox[-1].body)

        owner_try = self.call(
            "patch", f"restaurants/{self.restaurant.id}/", {"is_active": True}, user=self.owner
        )
        self.assertEqual(owner_try.status_code, 400)
        self.assertIn("is_active", owner_try.json())

        again = self.call("patch", f"admin/restaurants/{self.restaurant.id}/", {"is_active": True})
        self.assertTrue(again.json()["is_active"])
        self.assertFalse(again.json()["deactivated_by_admin"])
        self.assertIn("Grill", self.public_names())
        actions = list(
            AuditEvent.objects.filter(resource_type="restaurant").values_list("action", flat=True)
        )
        self.assertIn("restaurant_deactivated", actions)
        self.assertIn("restaurant_reactivated", actions)

    def test_owner_can_still_pause_and_resume_their_own_restaurant(self):
        path = f"restaurants/{self.restaurant.id}/"
        self.assertEqual(
            self.call("patch", path, {"is_active": False}, self.owner).status_code, 200
        )
        self.assertEqual(self.call("patch", path, {"is_active": True}, self.owner).status_code, 200)

    def test_update_needs_exactly_one_change(self):
        path = f"admin/restaurants/{self.restaurant.id}/"
        self.assertEqual(self.call("patch", path, {}).status_code, 400)
        both = {"is_active": False, "review_state": "approved"}
        self.assertEqual(self.call("patch", path, both).status_code, 400)

    def test_only_admins(self):
        path = f"admin/restaurants/{self.restaurant.id}/"
        response = self.call("patch", path, {"is_active": False}, user=self.owner)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.call("delete", path, user=self.owner).status_code, 403)


class RestaurantDeletionTests(ControlsTestCase):
    def test_delete_anonymises_hides_and_keeps_history(self):
        order = Order.objects.create(
            restaurant=self.restaurant, customer=self.guest, status=Order.Status.COMPLETED
        )
        payment = Payment.objects.create(
            order=order,
            restaurant=self.restaurant,
            amount="9.00",
            payment_method="cash",
            idempotency_key=uuid.uuid4(),
            recorded_by=self.owner,
        )
        Review.objects.create(restaurant=self.restaurant, customer=self.guest, rating=5)
        FavoriteRestaurant.objects.create(customer=self.guest, restaurant=self.restaurant)
        table = RestaurantTable.objects.create(
            restaurant=self.restaurant, table_number=1, capacity=4
        )
        booking = Reservation.objects.create(
            restaurant=self.restaurant,
            table=table,
            customer=self.guest,
            reservation_date=date.today() + timedelta(days=2),
            start_time="19:00",
            end_time="20:00",
            party_size=2,
        )

        with self.captureOnCommitCallbacks(execute=True):
            response = self.call("delete", f"admin/restaurants/{self.restaurant.id}/")
        self.assertEqual(response.status_code, 204)

        # Gone everywhere...
        self.assertFalse(Restaurant.objects.filter(pk=self.restaurant.pk).exists())
        self.assertNotIn("Grill", self.public_names())
        self.assertEqual(
            self.call("get", f"admin/restaurants/{self.restaurant.id}/").status_code, 404
        )
        workspace = self.call("get", "restaurants/", user=self.owner).json()
        workspace = workspace["results"] if isinstance(workspace, dict) else workspace
        self.assertEqual(workspace, [])
        self.assertFalse(RestaurantMembership.objects.filter(user=self.staff).exists())
        self.assertFalse(MenuItem.objects.filter(pk=self.dish.pk).exists())
        self.assertFalse(Review.objects.exists())
        self.assertFalse(FavoriteRestaurant.objects.exists())
        # ...anonymised...
        row = Restaurant.all_objects.get(pk=self.restaurant.pk)
        self.assertEqual(
            (row.name, row.address, row.phone), (f"Deleted restaurant #{row.pk}", "", "")
        )
        self.assertIsNotNone(row.deleted_at)
        # ...while orders, payments and the audit trail stay.
        order.refresh_from_db()
        payment.refresh_from_db()
        self.assertEqual(order.restaurant_id, row.pk)
        self.assertEqual(payment.restaurant_id, row.pk)
        booking.refresh_from_db()
        self.assertEqual(booking.status, Reservation.Status.CANCELLED)
        self.assertTrue(any("guest@example.com" in m.to for m in mail.outbox))
        event = AuditEvent.objects.get(action="restaurant_deleted")
        self.assertEqual(event.metadata["cancelled_reservations"], 1)

    def test_open_orders_block_deletion(self):
        Order.objects.create(restaurant=self.restaurant, status=Order.Status.PREPARING)
        response = self.call("delete", f"admin/restaurants/{self.restaurant.id}/")
        self.assertEqual(response.status_code, 400)
        self.assertIn("open order", response.json()["detail"])
        self.assertTrue(Restaurant.objects.filter(pk=self.restaurant.pk).exists())

    def test_owner_of_a_deleted_restaurant_can_then_be_deleted(self):
        self.assertEqual(self.call("delete", f"admin/users/{self.owner.id}/").status_code, 400)
        self.call("delete", f"admin/restaurants/{self.restaurant.id}/")
        self.assertEqual(self.call("delete", f"admin/users/{self.owner.id}/").status_code, 204)


class StaffAccessTests(ControlsTestCase):
    def test_admin_removes_a_member(self):
        response = self.call("delete", f"admin/memberships/{self.membership.id}/")
        self.assertEqual(response.status_code, 204)
        self.assertFalse(RestaurantMembership.objects.filter(pk=self.membership.pk).exists())
        self.assertTrue(AuditEvent.objects.filter(action="membership_removed").exists())
        workspace = self.call("get", "restaurants/", user=self.staff).json()
        workspace = workspace["results"] if isinstance(workspace, dict) else workspace
        self.assertEqual(workspace, [])

    def test_owner_membership_cannot_be_removed(self):
        owner_row = RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=self.owner, role=RestaurantMembership.Role.OWNER
        )
        response = self.call("delete", f"admin/memberships/{owner_row.id}/")
        self.assertEqual(response.status_code, 400)


class ReviewModerationTests(ControlsTestCase):
    def setUp(self):
        super().setUp()
        self.review = Review.objects.create(
            restaurant=self.restaurant, customer=self.guest, rating=1, comment="Rude words"
        )
        Review.objects.create(restaurant=self.restaurant, customer=self.staff, rating=5)

    def public_reviews(self):
        rows = self.client.get(f"/api/v1/public/restaurants/{self.restaurant.id}/reviews/").json()
        return rows["results"] if isinstance(rows, dict) else rows

    def public_rating(self):
        rows = self.client.get("/api/v1/public/restaurants/").json()
        rows = rows["results"] if isinstance(rows, dict) else rows
        return rows[0]["rating"], rows[0]["review_count"]

    def test_hidden_reviews_leave_lists_and_ratings_until_shown_again(self):
        self.assertEqual(self.public_rating(), (3.0, 2))
        listed = self.call("get", "admin/reviews/").json()["results"]
        self.assertEqual(len(listed), 2)

        hidden = self.call("patch", f"admin/reviews/{self.review.id}/", {"hidden": True})
        self.assertTrue(hidden.json()["hidden"])
        self.assertEqual(self.public_rating(), (5.0, 1))
        self.assertEqual(len(self.public_reviews()), 1)
        self.assertEqual(len(self.call("get", "admin/reviews/").json()["results"]), 2)

        self.call("patch", f"admin/reviews/{self.review.id}/", {"hidden": False})
        self.assertEqual(self.public_rating(), (3.0, 2))
        actions = set(AuditEvent.objects.values_list("action", flat=True))
        self.assertTrue({"review_hidden", "review_shown"} <= actions)

    def test_admin_deletes_a_review(self):
        response = self.call("delete", f"admin/reviews/{self.review.id}/")
        self.assertEqual(response.status_code, 204)
        self.assertFalse(Review.objects.filter(pk=self.review.pk).exists())
        event = AuditEvent.objects.get(action="review_removed")
        self.assertEqual(event.metadata["by"], "platform_admin")


class MenuModerationTests(ControlsTestCase):
    def test_admin_sees_the_whole_menu_and_hides_shows_and_deletes(self):
        menu = self.call("get", f"admin/restaurants/{self.restaurant.id}/menu/").json()
        self.assertEqual(menu[0]["items"][0]["name"], "Brochette")

        item = f"admin/menu-items/{self.dish.id}/"
        self.assertTrue(self.call("patch", item, {"hidden": True}).json()["hidden"])
        self.dish.refresh_from_db()
        self.assertIsNotNone(self.dish.hidden_by_admin_at)
        self.assertTrue(self.dish.is_available)  # the owner's own switch is untouched
        public = self.client.get(f"/api/v1/restaurants/{self.restaurant.id}/menu/").json()
        self.assertEqual(public["categories"][0]["items"], [])

        # The owner cannot bring it back by switching the dish on.
        owner_item = f"menu/items/{self.dish.id}/"
        self.call("patch", owner_item, {"is_available": True}, user=self.owner)
        self.dish.refresh_from_db()
        self.assertIsNotNone(self.dish.hidden_by_admin_at)
        self.assertTrue(self.call("get", owner_item, user=self.owner).json()["hidden_by_admin"])
        self.assertFalse(self.call("patch", item, {"hidden": False}).json()["hidden"])
        self.assertTrue(self.call("patch", item, {"hidden": True}).json()["hidden"])
        category = f"admin/menu-categories/{self.category.id}/"
        self.assertFalse(self.call("patch", category, {"is_active": False}).json()["is_active"])
        self.assertTrue(self.call("patch", category, {"is_active": True}).json()["is_active"])

        self.assertEqual(self.call("delete", item).status_code, 204)
        self.assertEqual(self.call("delete", category).status_code, 204)
        self.assertFalse(MenuCategory.objects.filter(pk=self.category.pk).exists())
        changes = list(
            AuditEvent.objects.filter(action="menu_moderated").values_list(
                "metadata__change", flat=True
            )
        )
        self.assertEqual(
            sorted(changes), ["deleted", "deleted", "hidden", "hidden", "hidden", "shown", "shown"]
        )

    def test_past_orders_keep_deleted_dishes(self):
        order = Order.objects.create(restaurant=self.restaurant, status=Order.Status.COMPLETED)
        order.order_items.create(
            menu_item=self.dish,
            item_name="Brochette",
            unit_price="9.00",
            quantity=1,
            line_total="9.00",
        )
        self.call("delete", f"admin/menu-items/{self.dish.id}/")
        line = order.order_items.get()
        self.assertEqual((line.item_name, line.menu_item_id), ("Brochette", None))
