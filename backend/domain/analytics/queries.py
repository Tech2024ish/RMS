"""Database-side, read-only reporting aggregates; no writes are permitted."""

from decimal import Decimal

from django.db.models import (
    Case,
    CharField,
    Count,
    DecimalField,
    ExpressionWrapper,
    F,
    IntegerField,
    OuterRef,
    Q,
    QuerySet,
    Subquery,
    Sum,
    Value,
    When,
)
from django.db.models.functions import Coalesce, TruncDay, TruncMonth, TruncWeek

from domain.orders.models import Order, OrderItem
from domain.payments.models import Payment, Refund

REPORT_MONEY: DecimalField = DecimalField(max_digits=28, decimal_places=2)
ZERO_AMOUNT: Value = Value(Decimal("0.00"), output_field=REPORT_MONEY)


def orders_with_payment_balances(orders: QuerySet[Order]) -> QuerySet[Order]:
    payment_totals = (
        Payment.objects.filter(order_id=OuterRef("pk"), status=Payment.Status.COMPLETED)
        .order_by()
        .values("order_id")
        .annotate(total=Sum("amount"))
        .values("total")[:1]
    )
    refund_totals = (
        Refund.objects.filter(order_id=OuterRef("pk"))
        .order_by()
        .values("order_id")
        .annotate(total=Sum("amount"))
        .values("total")[:1]
    )
    # paid_total is net of refunds: money the restaurant actually kept.
    return (
        orders.annotate(
            gross_paid_total=Coalesce(
                Subquery(payment_totals, output_field=REPORT_MONEY),
                ZERO_AMOUNT,
                output_field=REPORT_MONEY,
            ),
            refunded_total=Coalesce(
                Subquery(refund_totals, output_field=REPORT_MONEY),
                ZERO_AMOUNT,
                output_field=REPORT_MONEY,
            ),
        )
        .annotate(
            paid_total=ExpressionWrapper(
                F("gross_paid_total") - F("refunded_total"), output_field=REPORT_MONEY
            )
        )
        .annotate(
            outstanding_total=ExpressionWrapper(
                F("total") - F("paid_total"), output_field=REPORT_MONEY
            )
        )
        .annotate(
            payment_status=Case(
                When(paid_total=0, then=Value("unpaid")),
                When(outstanding_total=0, then=Value("paid")),
                default=Value("partially_paid"),
                output_field=CharField(),
            )
        )
    )


def financial_summary_query(orders: QuerySet[Order]) -> dict[str, int | Decimal]:
    return orders_with_payment_balances(orders).aggregate(
        total_order_value=Coalesce(Sum("total"), ZERO_AMOUNT, output_field=REPORT_MONEY),
        total_amount_paid=Coalesce(Sum("paid_total"), ZERO_AMOUNT, output_field=REPORT_MONEY),
        total_refunded=Coalesce(Sum("refunded_total"), ZERO_AMOUNT, output_field=REPORT_MONEY),
        total_outstanding=Coalesce(
            Sum("outstanding_total"), ZERO_AMOUNT, output_field=REPORT_MONEY
        ),
        order_count=Count("pk"),
        paid_order_count=Count("pk", filter=Q(paid_total__gt=0, outstanding_total=0)),
        partially_paid_order_count=Count("pk", filter=Q(paid_total__gt=0, outstanding_total__gt=0)),
        unpaid_order_count=Count("pk", filter=Q(paid_total=0)),
    )


def payment_method_breakdown_query(*, restaurant_id: int, start, end_exclusive):
    return (
        Payment.objects.filter(
            restaurant_id=restaurant_id,
            status=Payment.Status.COMPLETED,
            created_at__gte=start,
            created_at__lt=end_exclusive,
        )
        .values("payment_method")
        .annotate(
            total_amount_paid=Coalesce(Sum("amount"), ZERO_AMOUNT, output_field=REPORT_MONEY),
            transaction_count=Count("pk"),
        )
        .order_by("payment_method")
    )


def order_status_breakdown_query(orders: QuerySet[Order]):
    return (
        orders.values("status")
        .annotate(
            order_count=Count("pk"),
            total_order_value=Coalesce(Sum("total"), ZERO_AMOUNT, output_field=REPORT_MONEY),
        )
        .order_by("status")
    )


def sales_trend_query(*, orders: QuerySet[Order], grouping: str, current_timezone):
    truncation = {
        "day": TruncDay,
        "week": TruncWeek,
        "month": TruncMonth,
    }[grouping]
    return (
        orders_with_payment_balances(orders)
        .exclude(status=Order.Status.CANCELLED)
        .annotate(period=truncation("created_at", tzinfo=current_timezone))
        .values("period")
        .annotate(
            order_count=Count("pk"),
            gross_sales=Coalesce(Sum("total"), ZERO_AMOUNT, output_field=REPORT_MONEY),
            paid_amount=Coalesce(Sum("paid_total"), ZERO_AMOUNT, output_field=REPORT_MONEY),
            outstanding_amount=Coalesce(
                Sum("outstanding_total"), ZERO_AMOUNT, output_field=REPORT_MONEY
            ),
        )
        .order_by("period")
    )


def menu_item_sales_query(order_items: QuerySet[OrderItem]):
    return order_items.values("menu_item_id", "item_name").annotate(
        quantity_sold=Coalesce(Sum("quantity"), Value(0), output_field=IntegerField()),
        gross_sales=Coalesce(Sum("line_total"), ZERO_AMOUNT, output_field=REPORT_MONEY),
        order_count=Count("order_id", distinct=True),
    )


def payment_collection_query(*, restaurant_id: int, start, end_exclusive) -> dict:
    return Payment.objects.filter(
        restaurant_id=restaurant_id,
        status=Payment.Status.COMPLETED,
        created_at__gte=start,
        created_at__lt=end_exclusive,
    ).aggregate(
        total_amount_collected=Coalesce(Sum("amount"), ZERO_AMOUNT, output_field=REPORT_MONEY),
        payment_count=Count("pk"),
    )
