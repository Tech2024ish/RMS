# mypy: ignore-errors

from django.core.validators import MinValueValidator
from django.db import models


class MenuCategory(models.Model):
    restaurant = models.ForeignKey(
        "restaurants.Restaurant", on_delete=models.CASCADE, related_name="menu_categories"
    )
    name = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    position = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["position", "name", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["restaurant", "name"], name="unique_category_name_per_restaurant"
            )
        ]
        indexes = [models.Index(fields=["restaurant", "is_active", "position"])]

    def __str__(self):
        return self.name


class MenuItem(models.Model):
    category = models.ForeignKey(MenuCategory, on_delete=models.CASCADE, related_name="items")
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True)
    price = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(0)])
    is_available = models.BooleanField(default=True)
    # Set while a platform admin hides the dish; the owner cannot undo it.
    hidden_by_admin_at = models.DateTimeField(null=True, blank=True)
    # Set while the dish has an uploaded photo (MenuItemPhoto).
    photo_updated_at = models.DateTimeField(null=True, blank=True)
    # Stock items the dish is made from (same restaurant). While an active one is out of
    # stock the dish shows as sold out and cannot be ordered; see menu/stock.py.
    ingredients = models.ManyToManyField(
        "inventory.InventoryItem", blank=True, related_name="dishes"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["category", "name"], name="unique_item_name_per_category"
            )
        ]
        indexes = [models.Index(fields=["category", "is_available"])]

    def __str__(self):
        return self.name


class MenuItemPhoto(models.Model):
    """A dish photo, kept in the database so no file storage is needed.

    Stored re-encoded as JPEG (see common/images.py); served at
    /api/v1/public/menu-items/<id>/photo/.
    """

    item = models.OneToOneField(
        MenuItem, on_delete=models.CASCADE, primary_key=True, related_name="photo"
    )
    data = models.BinaryField()
    content_type = models.CharField(max_length=32)
    width = models.PositiveIntegerField()
    height = models.PositiveIntegerField()
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Photo of item {self.item_id} ({self.width}x{self.height})"
