# mypy: ignore-errors

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models

from domain.restaurants.models import Restaurant


class InventoryItem(models.Model):
    class Unit(models.TextChoices):
        EACH = "each", "Each"
        GRAM = "g", "Gram"
        KILOGRAM = "kg", "Kilogram"
        MILLILITER = "ml", "Milliliter"
        LITER = "l", "Liter"

    restaurant = models.ForeignKey(
        Restaurant, on_delete=models.CASCADE, related_name="inventory_items"
    )
    name = models.CharField(max_length=150)
    unit = models.CharField(max_length=8, choices=Unit.choices)
    # Stock at or below this level counts as low; empty means no threshold is set.
    reorder_level = models.DecimalField(
        max_digits=14,
        decimal_places=3,
        null=True,
        blank=True,
        validators=[MinValueValidator(0)],
    )
    is_active = models.BooleanField(default=True)
    # Set while the item has a photo (InventoryItemPhoto).
    photo_updated_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["restaurant", "name"], name="inventory_item_name_per_restaurant"
            ),
            models.CheckConstraint(
                condition=models.Q(unit__in=["each", "g", "kg", "ml", "l"]),
                name="inventory_item_unit_valid",
            ),
        ]
        indexes = [models.Index(fields=["restaurant", "is_active", "name"])]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            previous_unit = (
                type(self).objects.filter(pk=self.pk).values_list("unit", flat=True).first()
            )
            if previous_unit is not None and previous_unit != self.unit and self.movements.exists():
                raise ValidationError(
                    "The measurement unit cannot change after stock movements exist."
                )
        return super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} ({self.unit}) at {self.restaurant}"


class InventoryItemPhoto(models.Model):
    """A stock item photo, kept in the database like dish photos (see common/images.py).

    Served only to the restaurant's team at
    /api/v1/restaurants/<restaurant_id>/inventory/items/<item_id>/photo/.
    """

    item = models.OneToOneField(
        InventoryItem, on_delete=models.CASCADE, primary_key=True, related_name="photo"
    )
    data = models.BinaryField()
    content_type = models.CharField(max_length=32)
    width = models.PositiveIntegerField()
    height = models.PositiveIntegerField()
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Photo of inventory item {self.item_id} ({self.width}x{self.height})"


class InventoryMovementQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise ValidationError("Inventory movements are immutable.")

    def delete(self):
        raise ValidationError("Inventory movements cannot be deleted.")


class InventoryMovement(models.Model):
    class Type(models.TextChoices):
        RECEIPT = "receipt", "Receipt"
        ISSUE = "issue", "Issue"
        WASTE = "waste", "Waste"
        ADJUSTMENT = "adjustment", "Adjustment"

    item = models.ForeignKey(InventoryItem, on_delete=models.PROTECT, related_name="movements")
    movement_type = models.CharField(max_length=16, choices=Type.choices)
    quantity_delta = models.DecimalField(max_digits=14, decimal_places=3)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="inventory_movements",
    )
    reference = models.CharField(max_length=120, blank=True)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(quantity_delta__gt=0) | models.Q(quantity_delta__lt=0),
                name="inventory_movement_nonzero",
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(movement_type="receipt", quantity_delta__gt=0)
                    | models.Q(movement_type__in=["issue", "waste"], quantity_delta__lt=0)
                    | models.Q(movement_type="adjustment")
                ),
                name="inventory_movement_type_sign_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(movement_type__in=["receipt", "issue", "waste", "adjustment"]),
                name="inventory_movement_type_valid",
            ),
        ]
        indexes = [models.Index(fields=["item", "created_at"])]

    objects = InventoryMovementQuerySet.as_manager()

    def save(self, *args, **kwargs):
        if self.pk is not None and type(self).objects.filter(pk=self.pk).exists():
            raise ValidationError("Inventory movements are immutable.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError("Inventory movements cannot be deleted.")

    def __str__(self):
        return f"{self.item}: {self.quantity_delta} {self.item.unit} ({self.movement_type})"
