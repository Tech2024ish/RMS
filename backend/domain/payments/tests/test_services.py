from decimal import Decimal
from uuid import uuid4

from django.core.exceptions import ValidationError as DjangoValidationError
from django.test import TestCase
from rest_framework.exceptions import NotFound, ValidationError

from domain.identity.models import User
from domain.menu.models import MenuCategory, MenuItem
from domain.orders.services import add_order_item, cancel_order
from domain.orders.services import create_order as create_order_service
from domain.restaurants.models import Restaurant

from ..models import Payment
from ..services import create_payment, payment_summary


class PaymentServiceTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Cafe")
        self.other_restaurant = Restaurant.objects.create(owner=self.owner, name="Other cafe")
        category = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        item = MenuItem.objects.create(category=category, name="Soup", price=Decimal("12.50"))
        self.order = create_order_service(
            restaurant=self.restaurant,
            actor=self.owner,
            items=[{"menu_item_id": item.pk, "quantity": 2}],
        )
        self.item = item

    def record(self, **overrides):
        values = {
            "restaurant": self.restaurant,
            "order_id": self.order.pk,
            "recorded_by": self.owner,
            "amount": Decimal("10.00"),
            "payment_method": Payment.Method.CASH,
            "idempotency_key": uuid4(),
        }
        values.update(overrides)
        return create_payment(**values)

    def test_payment_creation_and_decimal_summary(self):
        self.assertEqual(
            payment_summary(order=self.order),
            {
                "order_total": Decimal("25.00"),
                "paid_total": Decimal("0.00"),
                "refunded_total": Decimal("0.00"),
                "net_paid_total": Decimal("0.00"),
                "outstanding_total": Decimal("25.00"),
                "payment_status": "unpaid",
            },
        )
        self.record(amount=Decimal("7.35"))
        summary = payment_summary(order=self.order)
        self.assertEqual(summary["paid_total"], Decimal("7.35"))
        self.assertEqual(summary["outstanding_total"], Decimal("17.65"))
        self.assertEqual(summary["payment_status"], "partially_paid")
        self.record(amount=Decimal("17.65"))
        self.assertEqual(payment_summary(order=self.order)["payment_status"], "paid")

    def test_exact_outstanding_is_accepted_but_overpayment_is_rejected(self):
        self.record(amount=Decimal("25.00"))
        self.assertEqual(payment_summary(order=self.order)["outstanding_total"], Decimal("0.00"))
        with self.assertRaises(ValidationError):
            self.record(amount=Decimal("0.01"))

    def test_payment_is_idempotent_and_key_reuse_with_different_data_is_rejected(self):
        key = uuid4()
        payment, created = self.record(idempotency_key=key)
        retry, retry_created = self.record(idempotency_key=key)
        self.assertTrue(created)
        self.assertFalse(retry_created)
        self.assertEqual(retry.pk, payment.pk)
        with self.assertRaises(ValidationError):
            self.record(idempotency_key=key, amount=Decimal("9.00"))
        self.assertEqual(Payment.objects.filter(order=self.order).count(), 1)

    def test_order_scope_and_cancelled_orders_are_enforced(self):
        with self.assertRaises(NotFound):
            self.record(restaurant=self.other_restaurant)
        cancel_order(restaurant=self.restaurant, order_id=self.order.pk, actor=self.owner)
        with self.assertRaises(ValidationError):
            self.record()

    def test_payments_prevent_order_cancellation_and_item_amount_changes(self):
        self.record()
        with self.assertRaises(ValidationError):
            cancel_order(restaurant=self.restaurant, order_id=self.order.pk, actor=self.owner)
        with self.assertRaises(ValidationError):
            add_order_item(
                restaurant=self.restaurant,
                order_id=self.order.pk,
                menu_item_id=self.item.pk,
                quantity=1,
            )
        self.order.refresh_from_db()
        self.assertEqual(self.order.total, Decimal("25.00"))

    def test_payment_is_immutable_and_order_restaurant_must_match(self):
        payment, _ = self.record()
        payment.amount = Decimal("1.00")
        with self.assertRaises(DjangoValidationError):
            payment.save()
        with self.assertRaises(DjangoValidationError):
            payment.delete()
        with self.assertRaises(DjangoValidationError):
            Payment.objects.create(
                order=self.order,
                restaurant=self.other_restaurant,
                amount=Decimal("1.00"),
                payment_method=Payment.Method.CASH,
                idempotency_key=uuid4(),
                recorded_by=self.owner,
            )
        self.assertEqual(Payment.objects.filter(order=self.order).count(), 1)

    def test_payment_defaults_to_completed_and_is_audited(self):
        payment, _ = self.record()
        self.assertEqual(payment.status, Payment.Status.COMPLETED)
        self.assertEqual(payment.recorded_by, self.owner)
        self.assertEqual(payment.restaurant_id, self.restaurant.pk)
        self.assertEqual(payment.order_id, self.order.pk)
