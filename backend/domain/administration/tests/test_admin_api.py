import uuid
from datetime import date

from django.core import mail
from django.core.exceptions import ValidationError as DjangoValidationError
from django.test import TestCase
from django.utils import timezone
from rest_framework_simplejwt.tokens import RefreshToken

from domain.audit.models import AuditEvent
from domain.identity.models import User
from domain.orders.models import Order
from domain.payments.models import Payment, Refund
from domain.platform.models import PlatformSettings, SecurityEvent
from domain.restaurants.models import Restaurant, RestaurantMembership

PASSWORD = "Secure-password-123"


def bearer(user):
    return {"HTTP_AUTHORIZATION": f"Bearer {RefreshToken.for_user(user).access_token}"}


class AdminTestCase(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user("admin@example.com", PASSWORD, is_staff=True)
        verified = {"email_verified_at": timezone.now()}
        self.owner = User.objects.create_user("owner@example.com", PASSWORD, **verified)
        self.manager = User.objects.create_user("manager@example.com", PASSWORD, **verified)
        self.guest = User.objects.create_user("guest@example.com", PASSWORD, **verified)
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Grill")
        RestaurantMembership.objects.create(
            restaurant=self.restaurant, user=self.manager, role=RestaurantMembership.Role.STAFF
        )

    def call(self, method, path, body=None, user=None):
        kwargs = bearer(user) if user else {}
        return getattr(self.client, method)(
            f"/api/v1/{path}", body or {}, content_type="application/json", **kwargs
        )


class AdminAccessTests(AdminTestCase):
    def test_only_platform_admins(self):
        self.assertEqual(self.call("get", "admin/users/", user=self.owner).status_code, 403)
        self.assertEqual(self.call("get", "admin/users/").status_code, 401)
        self.assertEqual(self.call("get", "admin/users/", user=self.admin).status_code, 200)

    def test_user_kinds_and_me_flag(self):
        rows = self.call("get", "admin/users/?page_size=100", user=self.admin).json()["results"]
        kinds = {row["email"]: row["kind"] for row in rows}
        self.assertEqual(kinds["admin@example.com"], "admin")
        self.assertEqual(kinds["owner@example.com"], "business")
        self.assertEqual(kinds["manager@example.com"], "business")
        self.assertEqual(kinds["guest@example.com"], "customer")
        me = self.call("get", "auth/me/", user=self.admin).json()
        self.assertTrue(me["is_platform_admin"])


class AdminActionTests(AdminTestCase):
    def test_deactivating_a_user_signs_them_out_and_is_audited(self):
        tokens = self.client.post(
            "/api/v1/auth/token/", {"email": "guest@example.com", "password": PASSWORD}
        ).json()
        response = self.call(
            "patch", f"admin/users/{self.guest.id}/", {"is_active": False}, self.admin
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["is_active"])
        refresh = self.client.post("/api/v1/auth/token/refresh/", {"refresh": tokens["refresh"]})
        self.assertEqual(refresh.status_code, 401)
        self.assertTrue(AuditEvent.objects.filter(action="user_deactivated").exists())

    def test_admins_cannot_change_themselves(self):
        response = self.call(
            "patch", f"admin/users/{self.admin.id}/", {"is_active": False}, self.admin
        )
        self.assertEqual(response.status_code, 400)

    def test_granting_admin_raises_a_role_escalation_event(self):
        self.call("patch", f"admin/users/{self.guest.id}/", {"is_platform_admin": True}, self.admin)
        event = SecurityEvent.objects.get(kind="role_escalation")
        self.assertEqual(event.severity, "high")

    def test_review_state_hides_restaurant_and_emails_owner(self):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.call(
                "patch",
                f"admin/restaurants/{self.restaurant.id}/",
                {"review_state": "suspended", "reason": "Unpaid fees"},
                self.admin,
            )
        self.assertEqual(response.json()["review_state"], "suspended")
        self.assertEqual(self.call("get", "public/restaurants/").json()["count"], 0)
        self.assertEqual(mail.outbox[-1].to, ["owner@example.com"])
        self.assertIn("Unpaid fees", mail.outbox[-1].body)

    def test_lists_and_health(self):
        Order.objects.create(restaurant=self.restaurant, total="5.00")
        today = date.today().isoformat()
        for path in (
            "admin/restaurants/",
            "admin/memberships/",
            f"admin/orders/?since={today}",
            f"admin/payments/?since={today}",
            f"admin/refunds/?since={today}",
            f"admin/reservations/?since={today}",
            f"admin/audit-events/?since={today}",
            "admin/security-events/",
        ):
            self.assertEqual(self.call("get", path, user=self.admin).status_code, 200, path)
        self.assertEqual(self.call("get", "admin/orders/", user=self.admin).json()["count"], 1)
        self.assertEqual(
            self.call("get", "admin/orders/?since=bad", user=self.admin).status_code, 400
        )
        health = self.call("get", "admin/health/", user=self.admin).json()
        self.assertEqual(health["components"]["database"]["status"], "operational")


class PlatformSettingsTests(AdminTestCase):
    def test_review_requirement_and_closed_registrations(self):
        saved = self.call(
            "patch",
            "admin/settings/",
            {"require_restaurant_review": True, "allow_business_registrations": False},
            self.admin,
        )
        self.assertEqual(saved.status_code, 200)
        # An existing owner may still add a location; it waits for review.
        created = self.call("post", "restaurants/", {"name": "Second"}, self.owner)
        self.assertEqual(created.json()["review_state"], "pending_review")
        # A brand-new business is turned away while registrations are closed.
        refused = self.call("post", "restaurants/", {"name": "New"}, self.guest)
        self.assertEqual(refused.status_code, 403)
        self.assertTrue(AuditEvent.objects.filter(action="platform_settings_updated").exists())

    def test_maintenance_mode_blocks_everyone_but_admins(self):
        self.call("patch", "admin/settings/", {"maintenance_mode": True}, self.admin)
        status = self.call("get", "platform/status/").json()
        self.assertTrue(status["maintenance"])
        blocked = self.call("get", "public/restaurants/")
        self.assertEqual(blocked.status_code, 503)
        self.assertTrue(blocked.json()["maintenance"])
        self.assertEqual(
            self.call("get", "restaurants/workspaces/", user=self.owner).status_code, 503
        )
        self.assertEqual(
            self.call("get", "restaurants/workspaces/", user=self.admin).status_code, 200
        )
        self.assertEqual(self.call("get", "auth/me/", user=self.owner).status_code, 200)

    def test_bad_settings_are_refused(self):
        response = self.call(
            "patch", "admin/settings/", {"default_timezone": "Mars/Base"}, self.admin
        )
        self.assertEqual(response.status_code, 400)


class SecurityDetectionTests(AdminTestCase):
    def test_failed_sign_in_burst(self):
        for _ in range(5):
            self.client.post("/api/v1/auth/token/", {"email": "owner@example.com", "password": "x"})
        event = SecurityEvent.objects.get(kind="failed_login_burst")
        self.assertEqual(event.email, "owner@example.com")
        # One event per burst, not one per attempt.
        self.client.post("/api/v1/auth/token/", {"email": "owner@example.com", "password": "x"})
        self.assertEqual(SecurityEvent.objects.filter(kind="failed_login_burst").count(), 1)

    def test_revoked_token_reuse(self):
        tokens = self.client.post(
            "/api/v1/auth/token/", {"email": "owner@example.com", "password": PASSWORD}
        ).json()
        self.client.post("/api/v1/auth/token/refresh/", {"refresh": tokens["refresh"]})
        reused = self.client.post("/api/v1/auth/token/refresh/", {"refresh": tokens["refresh"]})
        self.assertEqual(reused.status_code, 401)
        self.assertTrue(SecurityEvent.objects.filter(kind="token_reuse", user=self.owner).exists())

    def test_new_admin_browser(self):
        login = {"email": "admin@example.com", "password": PASSWORD}
        self.client.post("/api/v1/auth/token/", login, HTTP_USER_AGENT="Browser A")
        self.client.post("/api/v1/auth/token/", login, HTTP_USER_AGENT="Browser A")
        self.assertFalse(SecurityEvent.objects.filter(kind="new_admin_device").exists())
        self.client.post("/api/v1/auth/token/", login, HTTP_USER_AGENT="Browser B")
        self.assertTrue(SecurityEvent.objects.filter(kind="new_admin_device").exists())

    def test_promotion_to_manager_and_export_volume(self):
        membership = RestaurantMembership.objects.get(user=self.manager)
        self.call(
            "patch",
            f"restaurants/{self.restaurant.id}/members/{membership.id}/",
            {"role": "manager"},
            self.owner,
        )
        self.assertTrue(SecurityEvent.objects.filter(kind="role_escalation").exists())
        PlatformSettings.objects.update_or_create(pk=1, defaults={"export_alert_threshold": 2})
        today = date.today().isoformat()
        url = (
            f"restaurants/{self.restaurant.id}/reports/financial-summary/export/"
            f"?start_date={today}&end_date={today}"
        )
        for _ in range(3):
            self.assertEqual(self.call("get", url, user=self.owner).status_code, 200)
        self.assertEqual(AuditEvent.objects.filter(action="report_exported").count(), 3)
        self.assertTrue(SecurityEvent.objects.filter(kind="export_volume").exists())

    def test_admin_resolves_and_reopens_an_event(self):
        event = SecurityEvent.objects.create(kind="token_reuse", severity="high", summary="x")
        path = f"admin/security-events/{event.id}/"
        done = self.call("patch", path, {"resolved": True, "note": "Known device"}, self.admin)
        self.assertEqual(done.json()["resolved_by_email"], "admin@example.com")
        reopened = self.call("patch", path, {"resolved": False}, self.admin).json()
        self.assertFalse(reopened["resolved"])


class RefundTests(AdminTestCase):
    def setUp(self):
        super().setUp()
        self.order = Order.objects.create(restaurant=self.restaurant, total="20.00")
        self.payment = Payment.objects.create(
            order=self.order,
            restaurant=self.restaurant,
            amount="20.00",
            payment_method="cash",
            idempotency_key=uuid.uuid4(),
            recorded_by=self.owner,
        )
        self.url = f"restaurants/{self.restaurant.id}/orders/{self.order.id}/refunds/"

    def refund(self, amount, user=None, key=None):
        return self.call(
            "post",
            self.url,
            {
                "payment_id": self.payment.id,
                "amount": amount,
                "reason": "Cold food",
                "idempotency_key": str(key or uuid.uuid4()),
            },
            user or self.owner,
        )

    def test_refunds_cap_at_the_payment_and_are_idempotent(self):
        key = uuid.uuid4()
        self.assertEqual(self.refund("15.00", key=key).status_code, 201)
        self.assertEqual(self.refund("15.00", key=key).status_code, 200)
        self.assertEqual(self.refund("6.00").status_code, 400)
        summary = self.call(
            "get",
            f"restaurants/{self.restaurant.id}/orders/{self.order.id}/payment-summary/",
            user=self.owner,
        ).json()
        self.assertEqual(summary["refunded_total"], "15.00")
        self.assertEqual(summary["outstanding_total"], "15.00")
        report = self.call(
            "get",
            f"restaurants/{self.restaurant.id}/reports/financial-summary/"
            f"?start_date={date.today()}&end_date={date.today()}",
            user=self.owner,
        ).json()
        self.assertEqual(report["total_refunded"], "15.00")
        self.assertEqual(report["total_amount_paid"], "5.00")

    def test_staff_cannot_refund_and_refunds_are_immutable(self):
        self.assertEqual(self.refund("1.00", user=self.manager).status_code, 404)
        self.refund("1.00")
        refund = Refund.objects.get()
        with self.assertRaises(DjangoValidationError):
            refund.delete()

    def test_fully_refunded_orders_can_be_cancelled(self):
        cancel = f"restaurants/{self.restaurant.id}/orders/{self.order.id}/"
        self.assertEqual(self.call("delete", cancel, user=self.owner).status_code, 400)
        self.refund("20.00")
        self.assertIn(self.call("delete", cancel, user=self.owner).status_code, (200, 204))


class AdminDeleteUserTests(AdminTestCase):
    """Deleting erases the person's data but keeps the records other people rely on."""

    def test_deleting_erases_the_account_and_keeps_its_orders_and_audit_trail(self):
        from domain.customers.models import FavoriteRestaurant, Review

        self.client.post(
            "/api/v1/auth/token/", {"email": "guest@example.com", "password": PASSWORD}
        )
        order = Order.objects.create(restaurant=self.restaurant, customer=self.guest)
        FavoriteRestaurant.objects.create(customer=self.guest, restaurant=self.restaurant)
        Review.objects.create(restaurant=self.restaurant, customer=self.guest, rating=4)
        logins = AuditEvent.objects.filter(actor=self.guest).count()

        response = self.call("delete", f"admin/users/{self.guest.id}/", user=self.admin)
        self.assertEqual(response.status_code, 204)

        self.guest.refresh_from_db()
        self.assertIsNotNone(self.guest.deleted_at)
        self.assertFalse(self.guest.is_active)
        self.assertFalse(self.guest.has_usable_password())
        self.assertEqual(
            (self.guest.first_name, self.guest.phone, self.guest.preferences), ("", "", {})
        )
        self.assertNotIn("guest@example.com", self.guest.email)
        self.assertFalse(FavoriteRestaurant.objects.filter(customer=self.guest).exists())
        self.assertFalse(Review.objects.filter(customer=self.guest).exists())
        # Business records and history stay.
        order.refresh_from_db()
        self.assertEqual(order.customer_id, self.guest.id)
        self.assertEqual(AuditEvent.objects.filter(actor=self.guest).count(), logins)
        event = AuditEvent.objects.get(action="user_deleted")
        self.assertEqual((event.actor_id, event.resource_id), (self.admin.id, str(self.guest.id)))

    def test_deleted_account_cannot_sign_in_disappears_and_frees_the_email(self):
        self.call("delete", f"admin/users/{self.guest.id}/", user=self.admin)
        signin = self.client.post(
            "/api/v1/auth/token/", {"email": "guest@example.com", "password": PASSWORD}
        )
        self.assertEqual(signin.status_code, 401)
        emails = [
            row["email"]
            for row in self.call("get", "admin/users/?page_size=100", user=self.admin).json()[
                "results"
            ]
        ]
        self.assertNotIn(self.guest.email, emails)
        self.assertEqual(
            self.call("get", f"admin/users/{self.guest.id}/", user=self.admin).status_code, 404
        )
        again = self.client.post(
            "/api/v1/auth/register/", {"email": "guest@example.com", "password": PASSWORD}
        )
        self.assertEqual(again.status_code, 201)

    def test_deleting_a_team_member_removes_their_memberships(self):
        self.assertEqual(
            self.call("delete", f"admin/users/{self.manager.id}/", user=self.admin).status_code, 204
        )
        self.assertFalse(RestaurantMembership.objects.filter(user=self.manager).exists())

    def test_owners_must_hand_over_their_restaurants_first(self):
        response = self.call("delete", f"admin/users/{self.owner.id}/", user=self.admin)
        self.assertEqual(response.status_code, 400)
        self.assertIn("Grill", response.json()["detail"])
        self.owner.refresh_from_db()
        self.assertIsNone(self.owner.deleted_at)
        self.assertTrue(Restaurant.objects.filter(pk=self.restaurant.pk).exists())

    def test_admins_cannot_delete_themselves_and_others_cannot_delete_at_all(self):
        self.assertEqual(
            self.call("delete", f"admin/users/{self.admin.id}/", user=self.admin).status_code, 400
        )
        self.assertEqual(
            self.call("delete", f"admin/users/{self.guest.id}/", user=self.owner).status_code, 403
        )
        self.guest.refresh_from_db()
        self.assertIsNone(self.guest.deleted_at)
