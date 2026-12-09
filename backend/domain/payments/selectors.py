from decimal import Decimal

from django.db.models import Sum

from domain.orders.models import Order

from .models import Payment, Refund


def payments_for_order(*, order: Order):
    return Payment.objects.filter(order=order).select_related("recorded_by", "order")


def paid_total_for_order(*, order: Order) -> Decimal:
    total = payments_for_order(order=order).aggregate(total=Sum("amount"))["total"]
    return total if total is not None else Decimal("0.00")


def payments_for_restaurant(*, restaurant):
    """Every payment recorded at one restaurant, newest first."""
    return Payment.objects.filter(restaurant=restaurant).select_related("recorded_by", "order")


def refunds_for_order(*, order: Order):
    return Refund.objects.filter(order=order).select_related("recorded_by", "payment")


def refunds_for_restaurant(*, restaurant):
    return Refund.objects.filter(restaurant=restaurant).select_related("recorded_by", "payment")


def refunded_total_for_order(*, order: Order) -> Decimal:
    total = refunds_for_order(order=order).aggregate(total=Sum("amount"))["total"]
    return total if total is not None else Decimal("0.00")
