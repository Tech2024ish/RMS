from decimal import Decimal
from unittest import mock

from django.core.cache import cache
from django.test import TestCase, override_settings
from infrastructure.payments import momo as momo_client
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.menu.models import MenuCategory, MenuItem
from domain.orders.models import Order
from domain.orders.services import cancel_order, create_order
from domain.payments.models import MobileMoneyRequest, Payment
from domain.payments.momo import normalise_phone
from domain.restaurants.models import Restaurant

MOMO_SETTINGS = {
    "MOMO_SUBSCRIPTION_KEY": "test-subscription-key",
    "MOMO_API_USER": "test-user",
    "MOMO_API_KEY": "test-api-key",
    "MOMO_CURRENCY": "",
}
CLIENT = "domain.payments.momo.momo"


def bearer(user):
    return {"HTTP_AUTHORIZATION": f"Bearer {RefreshToken.for_user(user).access_token}"}


@override_settings(**MOMO_SETTINGS)
class MomoCheckoutTests(TestCase):
    def setUp(self):
        cache.clear()  # throttle counters
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.guest = User.objects.create_user("guest@example.com", "Secure-password-123")
        self.other = User.objects.create_user("other@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(
            owner=self.owner, name="Garden Bistro", currency="RWF"
        )
        category = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        dish = MenuItem.objects.create(category=category, name="Brochette", price="2500")
        self.order = create_order(
            restaurant=self.restaurant,
            actor=self.guest,
            customer=self.guest,
            items=[{"menu_item_id": dish.pk, "quantity": 2}],
        )
        self.url = f"/api/v1/me/orders/{self.order.pk}/momo/"

    def start(self, phone="0788 123 456", user=None):
        return self.client.post(
            self.url,
            {"phone": phone},
            content_type="application/json",
            **bearer(user or self.guest),
        )

    def check(self, user=None):
        return self.client.get(self.url, **bearer(user or self.guest))

    @mock.patch(f"{CLIENT}.request_to_pay")
    def test_start_asks_mtn_for_the_outstanding_amount(self, request_to_pay):
        response = self.start()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["status"], "pending")
        self.assertEqual(response.data["amount"], "5000.00")
        self.assertEqual(response.data["currency"], "RWF")
        self.assertEqual(response.data["phone"], "250788123456")
        kwargs = request_to_pay.call_args.kwargs
        self.assertEqual(kwargs["amount"], "5000")
        self.assertEqual(kwargs["currency"], "RWF")
        self.assertEqual(kwargs["phone"], "250788123456")
        self.assertEqual(str(kwargs["reference_id"]), response.data["reference_id"])
        self.assertFalse(Payment.objects.exists())

    @override_settings(MOMO_CURRENCY="EUR")
    @mock.patch(f"{CLIENT}.request_to_pay")
    def test_currency_setting_overrides_the_restaurant_currency(self, request_to_pay):
        self.assertEqual(self.start().data["currency"], "EUR")
        self.assertEqual(request_to_pay.call_args.kwargs["currency"], "EUR")

    @mock.patch(f"{CLIENT}.request_to_pay_status")
    @mock.patch(f"{CLIENT}.request_to_pay")
    def test_successful_payment_is_recorded_once(self, _request, status):
        self.start()
        status.return_value = {"status": "SUCCESSFUL", "financialTransactionId": "896106705"}

        first = self.check()
        second = self.check()

        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.data[0]["status"], "successful")
        self.assertEqual(second.data[0]["status"], "successful")
        payment = Payment.objects.get()
        self.assertEqual(payment.amount, Decimal("5000.00"))
        self.assertEqual(payment.payment_method, Payment.Method.MOBILE_MONEY)
        self.assertEqual(payment.reference, "MTN MoMo 896106705")
        self.assertEqual(payment.recorded_by, self.guest)
        self.assertEqual(first.data[0]["payment_id"], payment.pk)
        # MTN is not asked again once the request is settled.
        self.assertEqual(status.call_count, 1)

    @mock.patch(f"{CLIENT}.request_to_pay_status")
    @mock.patch(f"{CLIENT}.request_to_pay")
    def test_pending_and_failed_payments_record_nothing(self, _request, status):
        self.start()
        status.return_value = {"status": "PENDING"}
        self.assertEqual(self.check().data[0]["status"], "pending")

        status.return_value = {"status": "FAILED", "reason": "APPROVAL_REJECTED"}
        failed = self.check().data[0]

        self.assertEqual(failed["status"], "failed")
        self.assertEqual(failed["reason"], "APPROVAL_REJECTED")
        self.assertFalse(Payment.objects.exists())

    @mock.patch(f"{CLIENT}.request_to_pay_status")
    @mock.patch(f"{CLIENT}.request_to_pay")
    def test_mtn_unreachable_keeps_the_request_pending(self, _request, status):
        self.start()
        status.side_effect = momo_client.MomoError("MTN MoMo could not be reached.")
        self.assertEqual(self.check().data[0]["status"], "pending")

    @mock.patch(f"{CLIENT}.request_to_pay")
    def test_mtn_refusing_the_request_marks_it_failed(self, request_to_pay):
        request_to_pay.side_effect = momo_client.MomoError("MTN MoMo answered 400.")

        response = self.start()

        self.assertEqual(response.status_code, 502)
        self.assertEqual(MobileMoneyRequest.objects.get().status, "failed")

    @mock.patch(f"{CLIENT}.request_to_pay_status", return_value={"status": "PENDING"})
    @mock.patch(f"{CLIENT}.request_to_pay")
    def test_one_waiting_request_at_a_time(self, _request, _status):
        self.assertEqual(self.start().status_code, 201)
        again = self.start()
        self.assertEqual(again.status_code, 400)
        self.assertEqual(MobileMoneyRequest.objects.count(), 1)

    @mock.patch(f"{CLIENT}.request_to_pay")
    def test_paid_cancelled_and_foreign_orders_are_refused(self, _request):
        self.assertEqual(self.start(user=self.other).status_code, 404)
        self.assertEqual(self.check(user=self.other).status_code, 404)

        Payment.objects.create(
            order=self.order,
            amount=self.order.total,
            payment_method="cash",
            idempotency_key="00000000-0000-4000-8000-000000000001",
            recorded_by=self.owner,
        )
        self.assertEqual(self.start().status_code, 400)

        other_order = create_order(
            restaurant=self.restaurant,
            actor=self.guest,
            customer=self.guest,
            items=[{"menu_item_id": MenuItem.objects.get().pk, "quantity": 1}],
        )
        cancel_order(restaurant=self.restaurant, order_id=other_order.pk, actor=self.owner)
        cancelled = self.client.post(
            f"/api/v1/me/orders/{other_order.pk}/momo/",
            {"phone": "0788123456"},
            content_type="application/json",
            **bearer(self.guest),
        )
        self.assertEqual(cancelled.status_code, 400)

    @mock.patch(f"{CLIENT}.request_to_pay_status")
    @mock.patch(f"{CLIENT}.request_to_pay")
    def test_payment_for_an_order_cancelled_meanwhile_is_kept_for_a_refund(self, _r, status):
        self.start()
        Order.objects.filter(pk=self.order.pk).update(status=Order.Status.CANCELLED)
        status.return_value = {"status": "SUCCESSFUL", "financialTransactionId": "1"}

        result = self.check().data[0]

        self.assertEqual(result["status"], "successful")
        self.assertIsNone(result["payment_id"])
        self.assertIn("refund", result["reason"])
        self.assertFalse(Payment.objects.exists())

    def test_invalid_phone_is_rejected(self):
        self.assertEqual(self.start(phone="12").status_code, 400)

    @override_settings(MOMO_SUBSCRIPTION_KEY="")
    def test_unconfigured_momo_is_unavailable(self):
        self.assertEqual(self.start().status_code, 503)
        status = self.client.get("/api/v1/platform/status/")
        self.assertFalse(status.data["momo_enabled"])

    def test_platform_status_reports_momo(self):
        self.assertTrue(self.client.get("/api/v1/platform/status/").data["momo_enabled"])


class PhoneNumberTests(TestCase):
    def test_rwandan_local_numbers_get_the_country_code(self):
        self.assertEqual(normalise_phone("0788 123 456"), "250788123456")
        self.assertEqual(normalise_phone("+250 788-123-456"), "250788123456")
        self.assertEqual(normalise_phone("46733123450"), "46733123450")


@override_settings(**MOMO_SETTINGS)
class MomoClientTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_token_is_cached_until_it_expires(self):
        with mock.patch.object(
            momo_client, "_request", return_value=(200, {"access_token": "t", "expires_in": 3600})
        ) as request:
            self.assertEqual(momo_client._token(), "t")
            self.assertEqual(momo_client._token(), "t")
        self.assertEqual(request.call_count, 1)
        self.assertTrue(request.call_args.kwargs["headers"]["Authorization"].startswith("Basic "))

    def test_non_json_accepted_body_is_ignored(self):
        self.assertIsNone(momo_client._json_or_none(b"Accepted"))
        self.assertIsNone(momo_client._json_or_none(b"  "))
        self.assertEqual(momo_client._json_or_none(b'{"status": "PENDING"}'), {"status": "PENDING"})

    def test_messages_are_plain_text_for_mtn(self):
        self.assertEqual(
            momo_client._clean_text("Garden Bistro order #107"), "Garden Bistro order 107"
        )
        self.assertEqual(momo_client._clean_text("Brochette y'Inka"), "Brochette y'Inka")
