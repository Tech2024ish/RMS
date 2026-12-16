"""Give each dish–stock link the amount one serving uses.

MenuItem.ingredients becomes a ``through`` model over the table Django already created for
it (menu_menuitem_ingredients), so existing links are kept; they start at 1 per serving.
"""

from decimal import Decimal

import django.core.validators
import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("inventory", "0003_inventory_item_photo"),
        ("menu", "0004_menu_item_ingredients"),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            # The table and its columns already exist: only Django's model state changes.
            state_operations=[
                migrations.CreateModel(
                    name="MenuItemIngredient",
                    fields=[
                        (
                            "id",
                            models.BigAutoField(
                                auto_created=True, primary_key=True, serialize=False, verbose_name="ID"
                            ),
                        ),
                        (
                            "menu_item",
                            models.ForeignKey(
                                db_column="menuitem_id",
                                on_delete=django.db.models.deletion.CASCADE,
                                related_name="ingredient_links",
                                to="menu.menuitem",
                            ),
                        ),
                        (
                            "inventory_item",
                            models.ForeignKey(
                                db_column="inventoryitem_id",
                                on_delete=django.db.models.deletion.CASCADE,
                                related_name="dish_links",
                                to="inventory.inventoryitem",
                            ),
                        ),
                    ],
                    options={
                        "db_table": "menu_menuitem_ingredients",
                        "unique_together": {("menu_item", "inventory_item")},
                    },
                ),
                migrations.AlterField(
                    model_name="menuitem",
                    name="ingredients",
                    field=models.ManyToManyField(
                        blank=True,
                        related_name="dishes",
                        through="menu.MenuItemIngredient",
                        to="inventory.inventoryitem",
                    ),
                ),
            ],
        ),
        migrations.AddField(
            model_name="menuitemingredient",
            name="quantity",
            field=models.DecimalField(
                decimal_places=3,
                default=Decimal("1"),
                max_digits=14,
                validators=[django.core.validators.MinValueValidator(Decimal("0.001"))],
            ),
        ),
        migrations.AddConstraint(
            model_name="menuitemingredient",
            constraint=models.CheckConstraint(
                condition=models.Q(quantity__gt=0), name="menu_ingredient_quantity_positive"
            ),
        ),
    ]
