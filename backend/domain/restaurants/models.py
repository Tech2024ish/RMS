# mypy: ignore-errors

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models


class RestaurantManager(models.Manager):
    """Deleted restaurants are gone from the platform: every lookup skips them.

    Restaurant.all_objects still sees them; foreign keys from orders and payments
    resolve through the base manager, so history keeps its restaurant.
    """

    def get_queryset(self):
        return super().get_queryset().filter(deleted_at__isnull=True)


class Restaurant(models.Model):
    class ReviewState(models.TextChoices):
        PENDING_REVIEW = "pending_review", "Pending review"
        APPROVED = "approved", "Approved"
        SUSPENDED = "suspended", "Suspended"

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="restaurants"
    )
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True)
    address = models.CharField(max_length=255, blank=True)
    phone = models.CharField(max_length=32, blank=True)
    is_active = models.BooleanField(default=True)
    # Set when a platform admin deactivates the restaurant: only an admin can reactivate it.
    deactivated_by_admin_at = models.DateTimeField(null=True, blank=True)
    # Set when a platform admin deletes it: anonymised and hidden, history kept.
    deleted_at = models.DateTimeField(null=True, blank=True)
    # Platform review: only approved restaurants are listed to guests.
    review_state = models.CharField(
        max_length=16, choices=ReviewState.choices, default=ReviewState.APPROVED
    )

    # Public listing
    cuisine = models.CharField(max_length=60, blank=True)
    price_level = models.PositiveSmallIntegerField(
        default=2, validators=[MinValueValidator(1), MaxValueValidator(4)]
    )
    neighborhood = models.CharField(max_length=80, blank=True)
    image_url = models.URLField(max_length=500, blank=True)
    # Set while an uploaded cover photo (RestaurantCover) replaces image_url.
    cover_updated_at = models.DateTimeField(null=True, blank=True)
    tags = models.JSONField(default=list, blank=True)

    # Service rules
    accepts_reservations = models.BooleanField(default=True)
    accepts_online_orders = models.BooleanField(default=True)
    auto_confirm_reservations = models.BooleanField(default=False)
    booking_duration_minutes = models.PositiveSmallIntegerField(
        default=120, validators=[MinValueValidator(30), MaxValueValidator(360)]
    )
    late_order_minutes = models.PositiveSmallIntegerField(
        default=30, validators=[MinValueValidator(5), MaxValueValidator(240)]
    )
    currency = models.CharField(max_length=3, default="USD")

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "id"]
        indexes = [models.Index(fields=["owner", "is_active"])]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(price_level__gte=1, price_level__lte=4),
                name="restaurant_price_level_range",
            ),
            models.CheckConstraint(
                condition=models.Q(review_state__in=["pending_review", "approved", "suspended"]),
                name="restaurant_review_state_valid",
            ),
        ]

    objects = RestaurantManager()
    all_objects = models.Manager()

    def __str__(self):
        return self.name


class RestaurantCover(models.Model):
    """An uploaded cover photo, kept in the database so no file storage is needed.

    Stored re-encoded as JPEG (see covers.py); served at
    /api/v1/public/restaurants/<id>/cover/.
    """

    restaurant = models.OneToOneField(
        Restaurant, on_delete=models.CASCADE, primary_key=True, related_name="cover"
    )
    data = models.BinaryField()
    content_type = models.CharField(max_length=32)
    width = models.PositiveIntegerField()
    height = models.PositiveIntegerField()
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Cover of {self.restaurant_id} ({self.width}x{self.height})"


class RestaurantMembership(models.Model):
    class Role(models.TextChoices):
        OWNER = "owner", "Owner"
        MANAGER = "manager", "Manager"
        STAFF = "staff", "Staff"

    restaurant = models.ForeignKey(Restaurant, on_delete=models.CASCADE, related_name="memberships")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="restaurant_memberships"
    )
    role = models.CharField(max_length=16, choices=Role.choices)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["restaurant_id", "user_id"]
        constraints = [
            models.UniqueConstraint(
                fields=["restaurant", "user"], name="unique_restaurant_membership"
            )
        ]
        indexes = [
            models.Index(fields=["restaurant", "role"]),
            models.Index(fields=["user", "restaurant"], name="restaurants_user_id_6cb2c5_idx"),
        ]

    def __str__(self):
        return f"{self.user} at {self.restaurant} ({self.role})"


class RestaurantTable(models.Model):
    class Status(models.TextChoices):
        AVAILABLE = "available", "Available"
        OCCUPIED = "occupied", "Occupied"
        RESERVED = "reserved", "Reserved"
        INACTIVE = "inactive", "Inactive"

    restaurant = models.ForeignKey(Restaurant, on_delete=models.CASCADE, related_name="tables")
    table_number = models.PositiveIntegerField()
    capacity = models.PositiveIntegerField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.AVAILABLE)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["table_number", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["restaurant", "table_number"], name="unique_table_number_per_restaurant"
            ),
            models.CheckConstraint(
                condition=models.Q(table_number__gt=0), name="restaurant_table_number_positive"
            ),
            models.CheckConstraint(
                condition=models.Q(capacity__gt=0), name="restaurant_table_capacity_positive"
            ),
        ]
        indexes = [models.Index(fields=["restaurant", "status"])]

    def __str__(self):
        return f"{self.restaurant} table {self.table_number}"


class OpeningHours(models.Model):
    """One opening period per weekday; a day with no row is closed.

    ``closes_at`` of 00:00 means midnight (the end of that day).
    """

    restaurant = models.ForeignKey(
        Restaurant, on_delete=models.CASCADE, related_name="opening_hours"
    )
    weekday = models.PositiveSmallIntegerField(
        validators=[MaxValueValidator(6)], help_text="0 = Monday … 6 = Sunday"
    )
    opens_at = models.TimeField()
    closes_at = models.TimeField()

    class Meta:
        ordering = ["restaurant", "weekday"]
        constraints = [
            models.UniqueConstraint(
                fields=["restaurant", "weekday"], name="opening_hours_one_period_per_day"
            ),
            models.CheckConstraint(
                condition=models.Q(weekday__lte=6), name="opening_hours_weekday_range"
            ),
            models.CheckConstraint(
                condition=models.Q(closes_at__gt=models.F("opens_at"))
                | models.Q(closes_at="00:00"),
                name="opening_hours_close_after_open",
            ),
        ]

    def __str__(self):
        return f"{self.restaurant_id} day {self.weekday} {self.opens_at}-{self.closes_at}"
