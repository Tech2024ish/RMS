# mypy: ignore-errors

from django.contrib.auth import password_validation
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from domain.audit.models import AuditEvent
from domain.audit.services import record_audit_event

from .constants import LANGUAGES, preferences_for
from .models import User

PASSWORD_MISMATCH = "Passwords do not match."


def confirmation_field():
    """Optional repeat of a new password. Optional so older API clients keep working."""
    return serializers.CharField(write_only=True, required=False, trim_whitespace=False)


def check_confirmation(attrs, field, confirm_field):
    """Drop the confirmation from attrs and, when it was sent, require it to match."""
    confirm = attrs.pop(confirm_field, None)
    if confirm is not None and confirm != attrs.get(field):
        raise serializers.ValidationError({confirm_field: [PASSWORD_MISMATCH]})


class UserSerializer(serializers.ModelSerializer):
    email_verified = serializers.SerializerMethodField()
    is_platform_admin = serializers.BooleanField(source="is_staff", read_only=True)
    language = serializers.SerializerMethodField()
    # False for accounts opened with Google that have not set a password yet.
    has_password = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id",
            "email",
            "first_name",
            "last_name",
            "phone",
            "email_verified",
            "two_factor_enabled",
            "is_platform_admin",
            "language",
            "has_password",
            "last_login",
            "date_joined",
            "updated_at",
        )
        read_only_fields = fields

    def get_email_verified(self, user) -> bool:
        return user.email_verified_at is not None

    def get_has_password(self, user) -> bool:
        return user.has_usable_password()

    def get_language(self, user) -> str | None:
        return preferences_for(user)["language"]


class ProfileUpdateSerializer(serializers.Serializer):
    first_name = serializers.CharField(required=False, allow_blank=True, max_length=150)
    last_name = serializers.CharField(required=False, allow_blank=True, max_length=150)
    phone = serializers.CharField(required=False, allow_blank=True, max_length=32)
    email = serializers.EmailField(required=False)
    current_password = serializers.CharField(required=False, write_only=True, trim_whitespace=False)

    def validate_email(self, value):
        email = User.objects.normalize_email(value).lower()
        user = self.context["request"].user
        if User.objects.filter(email=email).exclude(pk=user.pk).exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return email


class RegistrationSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    password_confirm = confirmation_field()
    first_name = serializers.CharField(required=False, allow_blank=True, max_length=150)
    last_name = serializers.CharField(required=False, allow_blank=True, max_length=150)

    def validate_email(self, value):
        email = User.objects.normalize_email(value).lower()
        if User.objects.filter(email=email).exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return email

    def validate(self, attrs):
        check_confirmation(attrs, "password", "password_confirm")
        user = User(
            email=attrs["email"],
            first_name=attrs.get("first_name", ""),
            last_name=attrs.get("last_name", ""),
        )
        try:
            password_validation.validate_password(attrs["password"], user)
        except DjangoValidationError as exc:
            # Report weak passwords on the field the user must change.
            raise serializers.ValidationError({"password": list(exc.messages)}) from exc
        return attrs


class EmailTokenObtainPairSerializer(TokenObtainPairSerializer):
    username_field = "email"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["otp"] = serializers.CharField(required=False, allow_blank=True)

    @transaction.atomic
    def validate(self, attrs):
        result = super().validate(attrs)
        from .services import email_verification_required

        # Checked after the password, so it reveals nothing about other people's accounts.
        if email_verification_required(self.user):
            raise serializers.ValidationError(
                {
                    "email_unverified": [
                        "Confirm your email address first. We sent a 6-digit code to your inbox."
                    ]
                }
            )
        # Two-step verification is checked only after the password, so it reveals nothing.
        if self.user.two_factor_enabled:
            from .exceptions import InvalidOneTimeCodeError
            from .services import verify_one_time_code

            code = attrs.get("otp", "")
            if not code:
                raise serializers.ValidationError(
                    {"otp": ["Enter the 6-digit code from your authenticator app."]}
                )
            try:
                verify_one_time_code(user=self.user, code=code)
            except InvalidOneTimeCodeError as exc:
                raise serializers.ValidationError({"otp": [str(exc)]}) from exc
        record_audit_event(
            actor=self.user,
            action=AuditEvent.Action.LOGIN,
            resource_type=AuditEvent.ResourceType.USER,
            resource_id=self.user.pk,
        )
        return result


class LogoutSerializer(serializers.Serializer):
    refresh = serializers.CharField(write_only=True)


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password_confirm = confirmation_field()

    def validate(self, attrs):
        check_confirmation(attrs, "new_password", "new_password_confirm")
        return attrs

    def validate_new_password(self, value):
        password_validation.validate_password(value, self.context["request"].user)
        return value


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class EmailCodeSerializer(serializers.Serializer):
    email = serializers.EmailField()
    code = serializers.CharField(max_length=12)


class EmailOnlySerializer(serializers.Serializer):
    email = serializers.EmailField()


class PasswordResetCodeSerializer(serializers.Serializer):
    """Reset with the 6-digit code from the email."""

    email = serializers.EmailField()
    code = serializers.CharField(max_length=12)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password_confirm = confirmation_field()

    def validate(self, attrs):
        check_confirmation(attrs, "new_password", "new_password_confirm")
        account = User.objects.filter(
            email=User.objects.normalize_email(attrs["email"]).lower()
        ).first()
        try:
            password_validation.validate_password(attrs["new_password"], account)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"new_password": list(exc.messages)}) from exc
        return attrs


class PasswordResetConfirmSerializer(serializers.Serializer):
    """Reset with an older emailed link (uid + token)."""

    uid = serializers.CharField()
    token = serializers.CharField()
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password_confirm = confirmation_field()

    def validate(self, attrs):
        check_confirmation(attrs, "new_password", "new_password_confirm")
        try:
            user = User.objects.get(pk=force_str(urlsafe_base64_decode(attrs["uid"])))
        except (User.DoesNotExist, ValueError, TypeError, OverflowError) as exc:
            raise serializers.ValidationError(
                {"token": "Invalid or expired password reset link."}
            ) from exc
        attrs["user"] = user
        password_validation.validate_password(attrs["new_password"], user)
        return attrs


class GoogleSignInSerializer(serializers.Serializer):
    # The ID token Google Identity Services gives the browser.
    credential = serializers.CharField(max_length=4096, trim_whitespace=True)
    otp = serializers.CharField(required=False, allow_blank=True, max_length=12)


class EmailVerificationConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()

    def validate(self, attrs):
        try:
            attrs["user"] = User.objects.get(pk=force_str(urlsafe_base64_decode(attrs["uid"])))
        except (User.DoesNotExist, ValueError, TypeError, OverflowError) as exc:
            raise serializers.ValidationError(
                {"token": "This confirmation link is invalid or has expired."}
            ) from exc
        return attrs


class OneTimeCodeSerializer(serializers.Serializer):
    code = serializers.CharField()


class DisableTwoFactorSerializer(serializers.Serializer):
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    code = serializers.CharField()


class NotificationPreferencesSerializer(serializers.Serializer):
    orders = serializers.BooleanField(required=False)
    bookings = serializers.BooleanField(required=False)
    offers = serializers.BooleanField(required=False)
    reservations = serializers.BooleanField(required=False)
    stock = serializers.BooleanField(required=False)
    digest = serializers.BooleanField(required=False)


class PreferencesSerializer(serializers.Serializer):
    language = serializers.ChoiceField(choices=LANGUAGES, required=False)
    cuisines = serializers.ListField(
        child=serializers.CharField(max_length=40), required=False, max_length=20
    )
    notifications = NotificationPreferencesSerializer(required=False)
