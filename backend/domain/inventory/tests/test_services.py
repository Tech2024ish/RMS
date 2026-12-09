from decimal import Decimal

from django.test import TestCase
from rest_framework.exceptions import ValidationError

from domain.audit.models import AuditEvent
from domain.identity.models import User
from domain.inventory.models import InventoryItem, InventoryMovement
from domain.inventory.selectors import item_for_restaurant
from domain.inventory.services import create_item, create_movement, update_item
from domain.restaurants.models import Restaurant


class InventoryServiceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user("owner@example.com", "Strong-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.user, name="Cafe")
        self.item = create_item(
            restaurant=self.restaurant,
            actor=self.user,
            name="Oil",
            unit=InventoryItem.Unit.LITER,
        )

    def movement(self, movement_type, quantity_delta):
        return create_movement(
            restaurant=self.restaurant,
            item_id=self.item.pk,
            recorded_by=self.user,
            movement_type=movement_type,
            quantity_delta=Decimal(quantity_delta),
        )

    def test_reorder_level_changes_are_audited_as_text(self):
        update_item(item=self.item, actor=self.user, reorder_level=Decimal("5.000"))
        update_item(item=self.item, actor=self.user, reorder_level=None)
        events = AuditEvent.objects.filter(
            action=AuditEvent.Action.INVENTORY_ITEM_UPDATED, resource_id=str(self.item.pk)
        ).order_by("pk")
        self.assertEqual(
            [e.metadata["changes"]["reorder_level"] for e in events],
            [{"from": None, "to": "5.000"}, {"from": "5.000", "to": None}],
        )

    def test_receipt_issue_waste_adjustment_and_derived_balance(self):
        self.movement(InventoryMovement.Type.RECEIPT, "12.500")
        self.movement(InventoryMovement.Type.ISSUE, "2.250")
        self.movement(InventoryMovement.Type.WASTE, "0.250")
        self.movement(InventoryMovement.Type.ADJUSTMENT, "-1.000")
        item = item_for_restaurant(restaurant=self.restaurant, item_id=self.item.pk)
        self.assertEqual(item.balance, Decimal("9.000"))

    def test_negative_result_is_rejected_without_appending_ledger_row(self):
        with self.assertRaises(ValidationError):
            self.movement(InventoryMovement.Type.ISSUE, "0.001")
        self.assertEqual(InventoryMovement.objects.count(), 0)

    def test_archived_item_cannot_be_mutated_and_adjustment_cannot_be_zero(self):
        self.item.is_active = False
        self.item.save(update_fields=["is_active"])
        with self.assertRaises(ValidationError):
            self.movement(InventoryMovement.Type.RECEIPT, "1.000")
        self.item.is_active = True
        self.item.save(update_fields=["is_active"])
        with self.assertRaises(ValidationError):
            self.movement(InventoryMovement.Type.ADJUSTMENT, "0.000")
