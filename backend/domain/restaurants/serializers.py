from rest_framework import serializers

from domain.identity.models import User

from .covers import image_url_for
from .models import OpeningHours, Restaurant, RestaurantMembership, RestaurantTable

# Listing and service-rule fields the owner edits; shared by the owner and workspace views.
RESTAURANT_SETTINGS_FIELDS = (
    "cuisine",
    "price_level",
    "neighborhood",
    "image_url",
    "tags",
    "accepts_reservations",
    "accepts_online_orders",
    "auto_confirm_reservations",
    "booking_duration_minutes",
    "late_order_minutes",
    "currency",
)
RESTAURANT_FIELDS = (
    "id",
    "name",
    "description",
    "address",
    "phone",
    "is_active",
    "review_state",
    *RESTAURANT_SETTINGS_FIELDS,
    "opening_hours",
    "created_at",
    "updated_at",
)


class CoverImageMixin:
    """Reports the uploaded cover photo, when there is one, as ``image_url``."""

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if "image_url" in data:
            data["image_url"] = image_url_for(instance)
        return data


class OpeningHoursSerializer(serializers.ModelSerializer):
    class Meta:
        model = OpeningHours
        fields = ("weekday", "opens_at", "closes_at")


class OpeningHoursWeekSerializer(serializers.Serializer):
    """The whole week at once; days left out are closed."""

    days = OpeningHoursSerializer(many=True)

    def validate_days(self, days):
        weekdays = [day["weekday"] for day in days]
        if len(weekdays) != len(set(weekdays)):
            raise serializers.ValidationError("Each weekday can appear once.")
        for day in days:
            if day["weekday"] > 6:
                raise serializers.ValidationError("Weekdays run from 0 (Monday) to 6 (Sunday).")
            midnight = day["closes_at"].hour == 0 and day["closes_at"].minute == 0
            if not midnight and day["closes_at"] <= day["opens_at"]:
                raise serializers.ValidationError("Closing time must be after opening time.")
        return days


class RestaurantSerializer(CoverImageMixin, serializers.ModelSerializer):
    opening_hours = OpeningHoursSerializer(many=True, read_only=True)

    class Meta:
        model = Restaurant
        fields = RESTAURANT_FIELDS
        read_only_fields = ("id", "review_state", "opening_hours", "created_at", "updated_at")

    def validate_tags(self, tags):
        if not isinstance(tags, list) or not all(isinstance(t, str) for t in tags):
            raise serializers.ValidationError("Tags must be a list of words.")
        unique = {}
        for tag in (t.strip()[:30] for t in tags):
            if tag:
                unique.setdefault(tag.lower(), tag)
        cleaned = sorted(unique.values(), key=str.lower)
        if len(cleaned) > 12:
            raise serializers.ValidationError("Use at most 12 tags.")
        return cleaned

    def validate_currency(self, value):
        value = value.upper()
        if len(value) != 3 or not value.isalpha():
            raise serializers.ValidationError("Use a three-letter currency code, such as RWF.")
        return value


WORKSPACE_FIELDS = (*RESTAURANT_FIELDS, "role")


class WorkspaceRestaurantSerializer(CoverImageMixin, serializers.ModelSerializer):
    """A restaurant as seen by one of its team: includes the caller's role."""

    role = serializers.CharField(read_only=True)
    opening_hours = OpeningHoursSerializer(many=True, read_only=True)

    class Meta:
        model = Restaurant
        fields = WORKSPACE_FIELDS
        read_only_fields = WORKSPACE_FIELDS


class RestaurantMembershipSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source="user.id", read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)

    class Meta:
        model = RestaurantMembership
        fields = ("id", "user_id", "email", "role", "created_at", "updated_at")
        read_only_fields = fields


class AddRestaurantMemberSerializer(serializers.Serializer):
    """Identify the new member by ``user_id`` or by the ``email`` of an existing account."""

    user_id = serializers.PrimaryKeyRelatedField(
        source="user", queryset=User.objects.all(), required=False
    )
    email = serializers.EmailField(required=False, write_only=True)
    role = serializers.ChoiceField(
        choices=[RestaurantMembership.Role.MANAGER, RestaurantMembership.Role.STAFF]
    )

    def validate(self, attrs):
        email = attrs.pop("email", None)
        if "user" not in attrs:
            if not email:
                raise serializers.ValidationError({"user_id": "Provide user_id or email."})
            user = User.objects.filter(email__iexact=email.strip()).first()
            if user is None:
                raise serializers.ValidationError(
                    {"email": "No account uses this email. Ask them to register first."}
                )
            attrs["user"] = self._check_member(user, field="email")
        return attrs

    def validate_user_id(self, user):
        return self._check_member(user, field=None)

    def _check_member(self, user, field):
        restaurant = self.context["restaurant"]
        message = None
        if user.id == restaurant.owner_id:
            message = "The restaurant owner is not managed through memberships."
        elif RestaurantMembership.objects.filter(restaurant=restaurant, user=user).exists():
            message = "This user is already a restaurant member."
        if message:
            raise serializers.ValidationError({field: message} if field else message)
        return user


class UpdateRestaurantMemberSerializer(serializers.Serializer):
    role = serializers.ChoiceField(
        choices=[RestaurantMembership.Role.MANAGER, RestaurantMembership.Role.STAFF]
    )


class RestaurantTableSerializer(serializers.ModelSerializer):
    restaurant_id = serializers.IntegerField(source="restaurant.id", read_only=True)

    class Meta:
        model = RestaurantTable
        fields = (
            "id",
            "restaurant_id",
            "table_number",
            "capacity",
            "status",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "restaurant_id", "created_at", "updated_at")

    def validate_capacity(self, value):
        if value <= 0:
            raise serializers.ValidationError("Capacity must be greater than zero.")
        return value

    def validate_table_number(self, value):
        restaurant = self.context["restaurant"]
        queryset = RestaurantTable.objects.filter(restaurant=restaurant, table_number=value)
        if self.instance is not None:
            queryset = queryset.exclude(pk=self.instance.pk)
        if queryset.exists():
            raise serializers.ValidationError(
                "This table number already exists for the restaurant."
            )
        return value
