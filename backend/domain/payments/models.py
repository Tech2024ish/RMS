# mypy: ignore-errors

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import MinValueValidator
from django.db import models

from domain.orders.models import Order
from domain.restaurants.models import Restaurant


class Payment(models.Model):
    class Method(models.TextChoices):
        CASH = "cash", "Cash"
        MOBILE_MONEY = "mobile_money", "Mobile money"
        CARD = "card", "Card"
        BANK_TRANSFER = "bank_transfer", "Bank transfer"

    class Status(models.TextChoices):
        COMPLETED = "completed", "Completed"

    order = models.ForeignKey(Order, on_delete=models.PROTECT, related_name="payments")
    restaurant = models.ForeignKey(Restaurant, on_delete=models.PROTECT, related_name="payments")
    amount = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(0.01)],
    )
    payment_method = models.CharField(max_length=24, choices=Method.choices)
    status = models.CharField(
        max_length=16, choices=Status.choices, default=Status.COMPLETED, editable=False
    )
    idempotency_key = models.UUIDField()
    reference = models.CharField(max_length=120, blank=True)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="recorded_payments",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(amount__gt=0), name="payment_amount_positive"
            ),
            models.CheckConstraint(
                condition=models.Q(status__in=["completed"]), name="payment_status_valid"
            ),
            models.UniqueConstraint(
                fields=["order", "idempotency_key"], name="payment_order_idempotency_unique"
            ),
        ]
        indexes = [
            models.Index(fields=["restaurant", "created_at"]),
            models.Index(fields=["order", "created_at"]),
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None and type(self).objects.filter(pk=self.pk).exists():
            raise DjangoValidationError("Payment records are immutable.")
        order_restaurant_id = (
            Order.objects.filter(pk=self.order_id).values_list("restaurant_id", flat=True).first()
        )
        if order_restaurant_id is None:
            raise DjangoValidationError({"order": "A valid order is required."})
        if self.restaurant_id is None:
            self.restaurant_id = order_restaurant_id
        elif self.restaurant_id != order_restaurant_id:
            raise DjangoValidationError(
                {"restaurant": "Payment and order must share a restaurant."}
            )
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise DjangoValidationError("Payment records cannot be deleted.")

    def __str__(self):
        return f"Payment {self.pk} for order {self.order_id}: {self.amount}"


class Refund(models.Model):
    """Money returned against one payment. Like payments, refunds are never edited or deleted."""

    payment = models.ForeignKey(Payment, on_delete=models.PROTECT, related_name="refunds")
    order = models.ForeignKey(Order, on_delete=models.PROTECT, related_name="refunds")
    restaurant = models.ForeignKey(Restaurant, on_delete=models.PROTECT, related_name="refunds")
    amount = models.DecimalField(
        max_digits=14, decimal_places=2, validators=[MinValueValidator(0.01)]
    )
    reason = models.CharField(max_length=255)
    idempotency_key = models.UUIDField()
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="recorded_refunds"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="refund_amount_positive"),
            models.UniqueConstraint(
                fields=["payment", "idempotency_key"], name="refund_payment_idempotency_unique"
            ),
        ]
        indexes = [
            models.Index(fields=["restaurant", "created_at"]),
            models.Index(fields=["order", "created_at"]),
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None and type(self).objects.filter(pk=self.pk).exists():
            raise DjangoValidationError("Refund records are immutable.")
        payment = Payment.objects.filter(pk=self.payment_id).values("order_id", "restaurant_id")
        payment = payment.first()
        if payment is None:
            raise DjangoValidationError({"payment": "A valid payment is required."})
        if self.order_id != payment["order_id"] or self.restaurant_id != payment["restaurant_id"]:
            raise DjangoValidationError(
                {"payment": "Refund, payment and order must belong together."}
            )
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise DjangoValidationError("Refund records cannot be deleted.")

    def __str__(self):
        return f"Refund {self.pk} of payment {self.payment_id}: {self.amount}"


class MobileMoneyRequest(models.Model):
    """One "Pay with MoMo" attempt: MTN asks the guest's phone to approve the amount.

    MTN works in the background, so the request starts PENDING. When MTN reports SUCCESSFUL
    the money is recorded as an ordinary mobile-money Payment (linked here), using this
    request's reference as its idempotency key, so it can never be recorded twice.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SUCCESSFUL = "successful", "Successful"
        FAILED = "failed", "Failed"

    order = models.ForeignKey(Order, on_delete=models.PROTECT, related_name="momo_requests")
    restaurant = models.ForeignKey(
        Restaurant, on_delete=models.PROTECT, related_name="momo_requests"
    )
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="momo_requests"
    )
    # Sent to MTN as X-Reference-Id; MTN's status endpoint is keyed by it.
    reference_id = models.UUIDField(unique=True)
    phone = models.CharField(max_length=20)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    currency = models.CharField(max_length=3)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    reason = models.CharField(max_length=200, blank=True)
    financial_transaction_id = models.CharField(max_length=64, blank=True)
    payment = models.OneToOneField(
        Payment,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="momo_request",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="momo_amount_positive"),
            models.CheckConstraint(
                condition=models.Q(status__in=["pending", "successful", "failed"]),
                name="momo_status_valid",
            ),
        ]
        indexes = [models.Index(fields=["order", "created_at"])]

    def __str__(self):
        return f"MoMo request {self.reference_id} for order {self.order_id}: {self.status}"
