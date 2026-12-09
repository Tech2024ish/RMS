from decimal import Decimal

from rest_framework import serializers

from .models import Payment, Refund


class PaymentCreateSerializer(serializers.Serializer):
    amount = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=Decimal("0.01"))
    payment_method = serializers.ChoiceField(choices=Payment.Method.choices)
    idempotency_key = serializers.UUIDField()
    reference = serializers.CharField(required=False, allow_blank=True, max_length=120)


class PaymentSerializer(serializers.ModelSerializer):
    order_id = serializers.IntegerField(read_only=True)
    restaurant_id = serializers.IntegerField(read_only=True)
    recorded_by_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = Payment
        fields = (
            "id",
            "order_id",
            "restaurant_id",
            "amount",
            "payment_method",
            "status",
            "reference",
            "recorded_by_id",
            "created_at",
        )
        read_only_fields = fields


class PaymentSummarySerializer(serializers.Serializer):
    order_total = serializers.DecimalField(max_digits=14, decimal_places=2)
    paid_total = serializers.DecimalField(max_digits=14, decimal_places=2)
    refunded_total = serializers.DecimalField(max_digits=14, decimal_places=2)
    net_paid_total = serializers.DecimalField(max_digits=14, decimal_places=2)
    outstanding_total = serializers.DecimalField(max_digits=14, decimal_places=2)
    payment_status = serializers.ChoiceField(choices=("unpaid", "partially_paid", "paid"))


class RefundCreateSerializer(serializers.Serializer):
    payment_id = serializers.IntegerField(min_value=1)
    amount = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=Decimal("0.01"))
    reason = serializers.CharField(max_length=255)
    idempotency_key = serializers.UUIDField()


class RefundSerializer(serializers.ModelSerializer):
    payment_id = serializers.IntegerField(read_only=True)
    order_id = serializers.IntegerField(read_only=True)
    restaurant_id = serializers.IntegerField(read_only=True)
    recorded_by_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = Refund
        fields = (
            "id",
            "payment_id",
            "order_id",
            "restaurant_id",
            "amount",
            "reason",
            "recorded_by_id",
            "created_at",
        )
        read_only_fields = fields
