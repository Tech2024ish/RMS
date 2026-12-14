from rest_framework import serializers

from domain.audit.models import AuditEvent
from domain.audit.serializers import AuditEventSerializer
from domain.customers.models import Review
from domain.identity.models import User
from domain.menu.models import MenuCategory, MenuItem
from domain.platform.models import PlatformSettings, SecurityEvent
from domain.restaurants.models import Restaurant, RestaurantMembership
from domain.restaurants.serializers import RESTAURANT_FIELDS, OpeningHoursSerializer


class AdminUserSerializer(serializers.ModelSerializer):
    kind = serializers.SerializerMethodField()
    is_platform_admin = serializers.BooleanField(source="is_staff", read_only=True)
    email_verified = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id",
            "email",
            "first_name",
            "last_name",
            "phone",
            "kind",
            "is_active",
            "is_platform_admin",
            "email_verified",
            "two_factor_enabled",
            "date_joined",
            "last_login",
        )
        read_only_fields = fields

    def get_kind(self, user) -> str:
        """admin, business (owns or works at a restaurant) or customer."""
        if user.is_staff:
            return "admin"
        return "business" if getattr(user, "is_business", False) else "customer"

    def get_email_verified(self, user) -> bool:
        return user.email_verified_at is not None


class AdminUserUpdateSerializer(serializers.Serializer):
    is_active = serializers.BooleanField(required=False)
    is_platform_admin = serializers.BooleanField(required=False)


ADMIN_RESTAURANT_FIELDS = (*RESTAURANT_FIELDS, "owner_id", "owner_email", "deactivated_by_admin")


class AdminRestaurantSerializer(serializers.ModelSerializer):
    owner_id = serializers.IntegerField(read_only=True)
    # True when a platform admin deactivated it (the owner cannot reactivate it).
    deactivated_by_admin = serializers.SerializerMethodField()
    owner_email = serializers.EmailField(source="owner.email", read_only=True)
    opening_hours = OpeningHoursSerializer(many=True, read_only=True)

    class Meta:
        model = Restaurant
        fields = ADMIN_RESTAURANT_FIELDS
        read_only_fields = ADMIN_RESTAURANT_FIELDS

    def get_deactivated_by_admin(self, restaurant) -> bool:
        return restaurant.deactivated_by_admin_at is not None


class AdminRestaurantUpdateSerializer(serializers.Serializer):
    """Change the review state, or deactivate/reactivate the restaurant (one per request)."""

    review_state = serializers.ChoiceField(choices=Restaurant.ReviewState.choices, required=False)
    is_active = serializers.BooleanField(required=False)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500)

    def validate(self, attrs):
        if ("review_state" in attrs) == ("is_active" in attrs):
            raise serializers.ValidationError("Send either review_state or is_active.")
        return attrs


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500)


class AdminReviewSerializer(serializers.ModelSerializer):
    restaurant_id = serializers.IntegerField(read_only=True)
    restaurant_name = serializers.CharField(source="restaurant.name", read_only=True)
    customer_id = serializers.IntegerField(read_only=True)
    customer_email = serializers.EmailField(source="customer.email", read_only=True)
    customer_name = serializers.SerializerMethodField()
    hidden = serializers.SerializerMethodField()

    class Meta:
        model = Review
        fields = (
            "id",
            "restaurant_id",
            "restaurant_name",
            "customer_id",
            "customer_email",
            "customer_name",
            "rating",
            "comment",
            "hidden",
            "created_at",
        )
        read_only_fields = fields

    def get_customer_name(self, review) -> str:
        return f"{review.customer.first_name} {review.customer.last_name}".strip()

    def get_hidden(self, review) -> bool:
        return review.hidden_at is not None


class AdminReviewUpdateSerializer(serializers.Serializer):
    hidden = serializers.BooleanField()


class AdminMenuItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = MenuItem
        fields = ("id", "category_id", "name", "price", "is_available", "hidden")
        read_only_fields = fields

    hidden = serializers.SerializerMethodField()

    def get_hidden(self, item):
        return item.hidden_by_admin_at is not None


class AdminMenuCategorySerializer(serializers.ModelSerializer):
    items = AdminMenuItemSerializer(many=True, read_only=True)

    class Meta:
        model = MenuCategory
        fields = ("id", "name", "position", "is_active", "items")
        read_only_fields = fields


class ActiveSerializer(serializers.Serializer):
    is_active = serializers.BooleanField()


class HiddenSerializer(serializers.Serializer):
    hidden = serializers.BooleanField()


class AdminMembershipSerializer(serializers.ModelSerializer):
    restaurant_id = serializers.IntegerField(read_only=True)
    user_id = serializers.IntegerField(read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)

    class Meta:
        model = RestaurantMembership
        fields = ("id", "restaurant_id", "user_id", "email", "role", "created_at", "updated_at")
        read_only_fields = fields


ADMIN_AUDIT_FIELDS: tuple[str, ...] = (*AuditEventSerializer.Meta.fields, "restaurant_id")


class AdminAuditEventSerializer(AuditEventSerializer):
    restaurant_id = serializers.IntegerField(read_only=True, allow_null=True)

    class Meta:
        model = AuditEvent
        fields = ADMIN_AUDIT_FIELDS
        read_only_fields = ADMIN_AUDIT_FIELDS


class SecurityEventSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(read_only=True, allow_null=True)
    resolved_by_email = serializers.EmailField(
        source="resolved_by.email", read_only=True, allow_null=True
    )

    class Meta:
        model = SecurityEvent
        fields = (
            "id",
            "kind",
            "severity",
            "summary",
            "user_id",
            "email",
            "ip_address",
            "metadata",
            "resolved",
            "resolved_by_email",
            "resolved_at",
            "resolution_note",
            "created_at",
        )
        read_only_fields = fields


class SecurityEventUpdateSerializer(serializers.Serializer):
    resolved = serializers.BooleanField()
    note = serializers.CharField(required=False, allow_blank=True, max_length=500)


class PlatformSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlatformSettings
        fields = (
            "allow_business_registrations",
            "require_restaurant_review",
            "maintenance_mode",
            "maintenance_message",
            "export_alert_threshold",
            "default_currency",
            "default_timezone",
            "updated_at",
        )
        read_only_fields = ("updated_at",)

    def validate_default_currency(self, value):
        value = value.upper()
        if len(value) != 3 or not value.isalpha():
            raise serializers.ValidationError("Use a three-letter currency code, such as RWF.")
        return value

    def validate_default_timezone(self, value):
        from zoneinfo import available_timezones

        if value not in available_timezones():
            raise serializers.ValidationError("Choose a time zone such as Africa/Kigali.")
        return value
