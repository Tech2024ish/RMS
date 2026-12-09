from rest_framework import serializers

from domain.restaurants.models import RestaurantTable

from .models import Reservation


def _customer_identity(obj):
    customer = obj.customer
    if customer is None:
        return None
    name = f"{customer.first_name} {customer.last_name}".strip()
    return {"email": customer.email, "name": name}


class ReservationSerializer(serializers.ModelSerializer):
    restaurant_id = serializers.IntegerField(read_only=True)
    table_id = serializers.IntegerField(read_only=True)
    table_number = serializers.IntegerField(source="table.table_number", read_only=True)
    customer_id = serializers.IntegerField(read_only=True)
    customer = serializers.SerializerMethodField()

    class Meta:
        model = Reservation
        fields = (
            "id",
            "restaurant_id",
            "table_id",
            "table_number",
            "customer_id",
            "customer",
            "reservation_date",
            "start_time",
            "end_time",
            "party_size",
            "status",
            "notes",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_customer(self, obj):
        """Who booked: lets the restaurant team contact the guest."""
        return _customer_identity(obj)


class ReservationMutationSerializer(serializers.Serializer):
    table_id = serializers.IntegerField(required=True)
    reservation_date = serializers.DateField()
    start_time = serializers.TimeField()
    end_time = serializers.TimeField()
    party_size = serializers.IntegerField(min_value=1)
    status = serializers.ChoiceField(choices=Reservation.Status.choices, required=False)
    notes = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        restaurant = self.context["restaurant"]
        table_id = attrs.get("table_id", self.instance.table_id if self.instance else None)
        table = RestaurantTable.objects.filter(pk=table_id, restaurant=restaurant).first()
        if table is None:
            raise serializers.ValidationError({"table_id": "Invalid table for this restaurant."})
        start_time = attrs.get("start_time", self.instance.start_time if self.instance else None)
        end_time = attrs.get("end_time", self.instance.end_time if self.instance else None)
        party_size = attrs.get("party_size", self.instance.party_size if self.instance else None)
        if start_time is not None and end_time is not None and end_time <= start_time:
            raise serializers.ValidationError(
                {"end_time": "End time must be later than start time."}
            )
        if party_size is not None and party_size > table.capacity:
            raise serializers.ValidationError(
                {"party_size": "Party size exceeds the table capacity."}
            )
        schedule_changed = self.instance is None or any(
            key in attrs
            for key in ("table_id", "reservation_date", "start_time", "end_time", "party_size")
        )
        if schedule_changed and table.status == RestaurantTable.Status.INACTIVE:
            raise serializers.ValidationError(
                {"table_id": "Reservations cannot use an inactive table."}
            )
        if self.instance is None and "status" in attrs:
            raise serializers.ValidationError({"status": "New reservations start as pending."})
        return attrs
