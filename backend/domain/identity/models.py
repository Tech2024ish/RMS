# mypy: ignore-errors

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models


class UserManager(BaseUserManager["User"]):
    use_in_migrations = True

    def create_user(
        self, email: str, password: str | None = None, **extra_fields: object
    ) -> "User":
        if not email:
            raise ValueError("The email address is required.")
        email = self.normalize_email(email).lower()
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(
        self, email: str, password: str | None = None, **extra_fields: object
    ) -> "User":
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("is_active", True)
        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True.")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True.")
        return self.create_user(email, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    email = models.EmailField(unique=True)
    first_name = models.CharField(max_length=150, blank=True)
    last_name = models.CharField(max_length=150, blank=True)
    phone = models.CharField(max_length=32, blank=True)
    # Favourite cuisines, newsletter consent and notification choices (see PREFERENCE_DEFAULTS).
    preferences = models.JSONField(default=dict, blank=True)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    date_joined = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    # Set when the person opens the link in their verification email.
    email_verified_at = models.DateTimeField(null=True, blank=True)
    # Two-step verification with an authenticator app (RFC 6238 one-time codes).
    totp_secret = models.CharField(max_length=64, blank=True)
    two_factor_enabled = models.BooleanField(default=False)
    # Time step of the last accepted code, so a code cannot be used twice.
    totp_last_step = models.BigIntegerField(default=0)
    # Google account ID ("sub" claim) once the person has used "Continue with Google".
    google_subject = models.CharField(max_length=255, unique=True, null=True, blank=True)
    # Set when an administrator deletes the account. The row stays (anonymised) so orders,
    # payments and the audit log keep pointing at something; see administration.delete_user.
    deleted_at = models.DateTimeField(null=True, blank=True)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS: list[str] = []

    class Meta:
        ordering = ["id"]

    def __str__(self) -> str:
        return self.email
