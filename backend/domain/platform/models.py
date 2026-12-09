# mypy: ignore-errors

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models


class PlatformSettings(models.Model):
    """Rules for the whole platform, edited by platform administrators. One row only."""

    allow_business_registrations = models.BooleanField(default=True)
    # When on, new restaurants stay hidden from guests until an administrator approves them.
    require_restaurant_review = models.BooleanField(default=False)
    maintenance_mode = models.BooleanField(default=False)
    maintenance_message = models.CharField(
        max_length=240, default="We are upgrading RMS and will be back shortly."
    )
    # Raise a security event when one account exports more files than this in a day.
    export_alert_threshold = models.PositiveIntegerField(
        default=50, validators=[MinValueValidator(1), MaxValueValidator(10_000)]
    )
    default_currency = models.CharField(max_length=3, default="USD")
    default_timezone = models.CharField(max_length=64, default="Africa/Kigali")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "platform settings"
        constraints = [models.CheckConstraint(condition=models.Q(id=1), name="platform_singleton")]

    def save(self, *args, **kwargs):
        self.pk = 1
        return super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        settings_row, _ = cls.objects.get_or_create(pk=1)
        return settings_row


class SecurityEvent(models.Model):
    """Something a platform administrator should look at."""

    class Kind(models.TextChoices):
        FAILED_LOGIN_BURST = "failed_login_burst", "Failed sign-in burst"
        NEW_ADMIN_DEVICE = "new_admin_device", "New administrator device"
        ROLE_ESCALATION = "role_escalation", "Role escalation"
        TOKEN_REUSE = "token_reuse", "Revoked token reuse"
        EXPORT_VOLUME = "export_volume", "Unusual export volume"

    class Severity(models.TextChoices):
        LOW = "low", "Low"
        MEDIUM = "medium", "Medium"
        HIGH = "high", "High"

    kind = models.CharField(max_length=32, choices=Kind.choices)
    severity = models.CharField(max_length=8, choices=Severity.choices)
    summary = models.CharField(max_length=255)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="security_events",
    )
    email = models.EmailField(blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    resolved = models.BooleanField(default=False)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="resolved_security_events",
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolution_note = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["resolved", "-created_at"]),
            models.Index(fields=["kind", "email", "-created_at"]),
        ]

    def __str__(self):
        return f"{self.kind}: {self.summary}"


class FailedLogin(models.Model):
    """One refused sign-in, kept to detect bursts. Old rows can be pruned freely."""

    email = models.EmailField()
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["email", "created_at"])]


class KnownDevice(models.Model):
    """Browsers a platform administrator has signed in from (hashed IP + user agent)."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="known_devices"
    )
    fingerprint = models.CharField(max_length=64)
    first_seen_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "fingerprint"], name="known_device_unique")
        ]


class ContactMessage(models.Model):
    """A message sent from the public "Contact us" form, read under Admin › Messages."""

    class Topic(models.TextChoices):
        GENERAL = "general", "General"
        SUPPORT = "support", "Support"
        SALES = "sales", "Sales"
        SUGGESTION = "suggestion", "Suggestion"
        WEBSITE_ISSUE = "website_issue", "Website issue"

    class Status(models.TextChoices):
        NEW = "new", "New"
        READ = "read", "Read"
        ARCHIVED = "archived", "Archived"

    name = models.CharField(max_length=100)
    email = models.EmailField(max_length=254)
    phone = models.CharField(max_length=32, blank=True)
    topic = models.CharField(max_length=16, choices=Topic.choices, default=Topic.GENERAL)
    subject = models.CharField(max_length=150, blank=True)
    message = models.TextField(max_length=2000)
    language = models.CharField(max_length=8, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.NEW)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["status", "created_at"])]

    def __str__(self):
        return f"{self.topic} from {self.email}"
