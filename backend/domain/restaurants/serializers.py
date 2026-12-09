from rest_framework import serializers

from domain.identity.models import User

from .models import Restaurant, RestaurantMembership, RestaurantTable


class RestaurantSerializer(serializers.ModelSerializer):
    class Meta:
        model = Restaurant
        fields = (
            "id",
            "name",
            "description",
            "address",
            "phone",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")


WORKSPACE_FIELDS = (
    "id",
    "name",
    "description",
    "address",
    "phone",
    "is_active",
    "created_at",
    "updated_at",
    "role",
)


class WorkspaceRestaurantSerializer(serializers.ModelSerializer):
    """A restaurant as seen by one of its team: includes the caller's role."""

    role = serializers.CharField(read_only=True)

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
