"""Guests paying their own order with MTN Mobile Money.

start_momo_payment asks MTN to send an approval prompt to the guest's phone for what is
still owed on the order. refresh_momo_request asks MTN how that went; once MTN reports
SUCCESSFUL the money is recorded through create_payment as a normal mobile-money payment.
"""

import logging
import re
import uuid
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from infrastructure.payments import momo
from rest_framework.exceptions import APIException, NotFound, ValidationError

from domain.orders.models import Order

from .models import MobileMoneyRequest, Payment
from .selectors import paid_total_for_order, refunded_total_for_order
from .services import create_payment

logger = logging.getLogger(__name__)

# A guest gets one approval prompt at a time; an older one has long timed out on MTN's side.
PENDING_WINDOW_SECONDS = 5 * 60


class MomoUnavailable(APIException):
    status_code = 503
    default_code = "momo_unavailable"
    default_detail = (
        "Paying with MTN MoMo is not available right now. Pay at the restaurant instead."
    )


class MomoFailed(APIException):
    status_code = 502
    default_code = "momo_failed"
    default_detail = "MTN MoMo did not accept the payment request. Please try again."


def normalise_phone(value: str) -> str:
    """MTN wants digits only with the country code: 0788 123 456 → 250788123456 (Rwanda)."""
    digits = re.sub(r"\D", "", value or "")
    if digits.startswith("0") and len(digits) == 10:
        digits = "250" + digits[1:]
    if not 9 <= len(digits) <= 15:
        raise ValidationError({"phone": "Enter the MoMo phone number, for example 0788 123 456."})
    return digits


def _amount_text(amount: Decimal) -> str:
    return str(int(amount)) if amount == amount.to_integral_value() else f"{amount:.2f}"


def start_momo_payment(*, customer, order_id, phone):
    if not momo.is_enabled():
        raise MomoUnavailable()
    phone = normalise_phone(phone)
    with transaction.atomic():
        order = (
            Order.objects.select_for_update()
            .select_related("restaurant")
            .filter(pk=order_id, customer=customer)
            .first()
        )
        if order is None:
            raise NotFound()
        if order.status == Order.Status.CANCELLED:
            raise ValidationError({"order": "This order was cancelled, so it cannot be paid."})
        outstanding = order.total - (
            paid_total_for_order(order=order) - refunded_total_for_order(order=order)
        )
        if outstanding <= 0:
            raise ValidationError({"order": "This order is already paid."})
        waiting = (
            order.momo_requests.filter(status=MobileMoneyRequest.Status.PENDING)
            .order_by("-created_at")
            .first()
        )
    if waiting is not None:
        refresh_momo_request(waiting)
        waiting.refresh_from_db()
        age = (waiting.updated_at - waiting.created_at).total_seconds()
        if waiting.status == MobileMoneyRequest.Status.PENDING and age < PENDING_WINDOW_SECONDS:
            raise ValidationError(
                {"order": "A payment request is already waiting for approval on your phone."}
            )

    request = MobileMoneyRequest.objects.create(
        order=order,
        restaurant=order.restaurant,
        requested_by=customer,
        reference_id=uuid.uuid4(),
        phone=phone,
        amount=outstanding,
        currency=settings.MOMO_CURRENCY or order.restaurant.currency,
    )
    try:
        momo.request_to_pay(
            reference_id=request.reference_id,
            amount=_amount_text(outstanding),
            currency=request.currency,
            phone=phone,
            external_id=f"rms-order-{order.pk}",
            payer_message=f"{order.restaurant.name} order {order.pk}",
            payee_note=f"RMS order {order.pk}",
        )
    except momo.MomoError as exc:
        request.status = MobileMoneyRequest.Status.FAILED
        request.reason = str(exc)[:200]
        request.save(update_fields=["status", "reason", "updated_at"])
        raise MomoFailed() from exc
    return request


def _reason_text(reason) -> str:
    if isinstance(reason, dict):
        reason = reason.get("message") or reason.get("code") or ""
    return str(reason or "")[:200]


def refresh_momo_request(request: MobileMoneyRequest) -> MobileMoneyRequest:
    """Ask MTN for the outcome of a pending request and record the payment when it succeeded."""
    if request.status != MobileMoneyRequest.Status.PENDING:
        return request
    try:
        result = momo.request_to_pay_status(request.reference_id)
    except momo.MomoError:
        # MTN unreachable: keep it pending and ask again on the next check.
        return request
    outcome = str(result.get("status", "")).upper()
    if outcome not in ("SUCCESSFUL", "FAILED"):
        return request

    with transaction.atomic():
        request = MobileMoneyRequest.objects.select_for_update().get(pk=request.pk)
        if request.status != MobileMoneyRequest.Status.PENDING:
            return request
        if outcome == "FAILED":
            request.status = MobileMoneyRequest.Status.FAILED
            request.reason = _reason_text(result.get("reason")) or "Not approved"
            request.save(update_fields=["status", "reason", "updated_at"])
            return request

        request.status = MobileMoneyRequest.Status.SUCCESSFUL
        request.financial_transaction_id = str(result.get("financialTransactionId") or "")[:64]
        try:
            payment, _ = create_payment(
                restaurant=request.restaurant,
                order_id=request.order_id,
                recorded_by=request.requested_by,
                amount=request.amount,
                payment_method=Payment.Method.MOBILE_MONEY,
                idempotency_key=request.reference_id,
                reference=f"MTN MoMo {request.financial_transaction_id}".strip(),
            )
            request.payment = payment
        except ValidationError as exc:
            # The guest paid, but the order changed meanwhile (cancelled, or paid at the
            # counter). Keep the evidence so the restaurant can refund the guest.
            logger.warning("MoMo payment %s could not be recorded: %s", request.reference_id, exc)
            request.reason = "Paid, but the order could not take the payment. Ask for a refund."
        request.save(
            update_fields=["status", "financial_transaction_id", "payment", "reason", "updated_at"]
        )
    return request
