# mypy: ignore-errors

from decimal import Decimal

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
    # Stock items the dish is made from (same restaurant), with the amount one serving uses.
    # While an active one is out of stock the dish shows as sold out and cannot be ordered
    # (menu/stock.py); completing an order uses up that amount (orders/services.py).
    ingredients = models.ManyToManyField(
        "inventory.InventoryItem",
        blank=True,
        related_name="dishes",
        through="MenuItemIngredient",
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


class MenuItemIngredient(models.Model):
    """How much of one stock item, in that item's unit, one serving of a dish uses."""

    # Columns keep the names of the table Django first created for MenuItem.ingredients.
    menu_item = models.ForeignKey(
        MenuItem, on_delete=models.CASCADE, db_column="menuitem_id", related_name="ingredient_links"
    )
    inventory_item = models.ForeignKey(
        "inventory.InventoryItem",
        on_delete=models.CASCADE,
        db_column="inventoryitem_id",
        related_name="dish_links",
    )
    quantity = models.DecimalField(
        max_digits=14,
        decimal_places=3,
        default=Decimal("1"),
        validators=[MinValueValidator(Decimal("0.001"))],
    )

    class Meta:
        db_table = "menu_menuitem_ingredients"
        unique_together = [("menu_item", "inventory_item")]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(quantity__gt=0), name="menu_ingredient_quantity_positive"
            )
        ]

    def __str__(self):
        return f"{self.quantity} of {self.inventory_item_id} in dish {self.menu_item_id}"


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
