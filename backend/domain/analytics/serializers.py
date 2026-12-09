from datetime import timedelta

from rest_framework import serializers

from domain.orders.models import Order
from domain.payments.models import Payment


class ReportDateRangeSerializer(serializers.Serializer):
    start_date = serializers.DateField(input_formats=["%Y-%m-%d"])
    end_date = serializers.DateField(input_formats=["%Y-%m-%d"])

    def validate(self, attrs):
        if attrs["start_date"] > attrs["end_date"]:
            raise serializers.ValidationError(
                {"end_date": "End date must be on or after start date."}
            )
        return attrs


class FinancialSummarySerializer(serializers.Serializer):
    total_order_value = serializers.DecimalField(max_digits=28, decimal_places=2)
    total_amount_paid = serializers.DecimalField(max_digits=28, decimal_places=2)
    total_refunded = serializers.DecimalField(max_digits=28, decimal_places=2)
    total_outstanding = serializers.DecimalField(max_digits=28, decimal_places=2)
    order_count = serializers.IntegerField()
    paid_order_count = serializers.IntegerField()
    partially_paid_order_count = serializers.IntegerField()
    unpaid_order_count = serializers.IntegerField()


class PaymentMethodBreakdownSerializer(serializers.Serializer):
    payment_method = serializers.ChoiceField(choices=Payment.Method.choices)
    total_amount_paid = serializers.DecimalField(max_digits=28, decimal_places=2)
    transaction_count = serializers.IntegerField()


class OrderStatusBreakdownSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=Order.Status.choices)
    order_count = serializers.IntegerField()
    total_order_value = serializers.DecimalField(max_digits=28, decimal_places=2)


class OutstandingOrderSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    status = serializers.ChoiceField(choices=Order.Status.choices)
    created_at = serializers.DateTimeField()
    customer_id = serializers.IntegerField(allow_null=True)
    table_id = serializers.IntegerField(allow_null=True)
    order_total = serializers.DecimalField(source="total", max_digits=14, decimal_places=2)
    paid_total = serializers.DecimalField(max_digits=28, decimal_places=2)
    outstanding_total = serializers.DecimalField(max_digits=28, decimal_places=2)
    payment_status = serializers.CharField()


class SalesTrendParametersSerializer(ReportDateRangeSerializer):
    grouping = serializers.ChoiceField(choices=("day", "week", "month"))

    def validate(self, attrs):
        attrs = super().validate(attrs)
        return validate_trend_bucket_limit(attrs, grouping_key="grouping")


class SalesTrendExportParametersSerializer(ReportDateRangeSerializer):
    group_by = serializers.ChoiceField(choices=("day", "week", "month"))

    def validate(self, attrs):
        attrs = super().validate(attrs)
        return validate_trend_bucket_limit(attrs, grouping_key="group_by")


def validate_trend_bucket_limit(attrs, *, grouping_key):
    bucket_limits = {"day": 366, "week": 520, "month": 120}
    bucket_count = (attrs["end_date"] - attrs["start_date"]).days + 1
    grouping = attrs[grouping_key]
    if grouping == "week":
        first_week = attrs["start_date"].weekday()
        last_week = attrs["end_date"].weekday()
        bucket_count = (
            (attrs["end_date"] - timedelta(days=last_week))
            - (attrs["start_date"] - timedelta(days=first_week))
        ).days // 7 + 1
    elif grouping == "month":
        first = attrs["start_date"]
        last = attrs["end_date"]
        bucket_count = (last.year - first.year) * 12 + last.month - first.month + 1
    if bucket_count > bucket_limits[grouping]:
        raise serializers.ValidationError(
            {"end_date": f"The selected range exceeds the maximum for {grouping} grouping."}
        )
    return attrs


class TopSellingParametersSerializer(ReportDateRangeSerializer):
    limit = serializers.IntegerField(required=False, min_value=1, max_value=50, default=10)


class SalesTrendRowSerializer(serializers.Serializer):
    period = serializers.DateField()
    order_count = serializers.IntegerField()
    gross_sales = serializers.DecimalField(max_digits=28, decimal_places=2)
    paid_amount = serializers.DecimalField(max_digits=28, decimal_places=2)
    outstanding_amount = serializers.DecimalField(max_digits=28, decimal_places=2)


class MenuItemSalesSerializer(serializers.Serializer):
    menu_item_id = serializers.IntegerField(allow_null=True)
    item_name = serializers.CharField()
    quantity_sold = serializers.IntegerField()
    gross_sales = serializers.DecimalField(max_digits=28, decimal_places=2)
    order_count = serializers.IntegerField()


class PaymentCollectionSerializer(serializers.Serializer):
    total_amount_collected = serializers.DecimalField(max_digits=28, decimal_places=2)
    payment_count = serializers.IntegerField()
    average_payment_amount = serializers.DecimalField(max_digits=28, decimal_places=2)
    by_method = PaymentMethodBreakdownSerializer(many=True)


class PerformanceSummarySerializer(serializers.Serializer):
    total_orders = serializers.IntegerField()
    gross_sales = serializers.DecimalField(max_digits=28, decimal_places=2)
    amount_collected = serializers.DecimalField(max_digits=28, decimal_places=2)
    outstanding_amount = serializers.DecimalField(max_digits=28, decimal_places=2)
    average_order_value = serializers.DecimalField(max_digits=28, decimal_places=2)
    paid_order_count = serializers.IntegerField()
    partially_paid_order_count = serializers.IntegerField()
    unpaid_order_count = serializers.IntegerField()
    payment_transaction_count = serializers.IntegerField()
