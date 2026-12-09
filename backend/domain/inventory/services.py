from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from rest_framework.exceptions import NotFound, ValidationError

from domain.audit.models import AuditEvent
from domain.audit.services import record_audit_event
from domain.restaurants.models import Restaurant

from .ledger import signed_quantity
from .models import InventoryItem, InventoryMovement


@transaction.atomic
def create_item(*, restaurant: Restaurant, actor, **data) -> InventoryItem:
    item = InventoryItem.objects.create(restaurant=restaurant, **data)
    record_audit_event(
        actor=actor,
        restaurant=restaurant,
        action=AuditEvent.Action.INVENTORY_ITEM_CREATED,
        resource_type=AuditEvent.ResourceType.INVENTORY_ITEM,
        resource_id=item.pk,
        metadata={"name": item.name, "unit": item.unit, "is_active": item.is_active},
    )
    return item


def _json_value(value):
    """Audit metadata is JSON: decimals (reorder levels) are stored as text."""
    return str(value) if isinstance(value, Decimal) else value


@transaction.atomic
def update_item(*, item: InventoryItem, actor, **data) -> InventoryItem:
    item = InventoryItem.objects.select_for_update().get(pk=item.pk)
    before = {field: getattr(item, field) for field in data}
    for field, value in data.items():
        setattr(item, field, value)
    item.save(update_fields=[*data.keys(), "updated_at"])
    changes = {
        field: {"from": _json_value(before[field]), "to": _json_value(getattr(item, field))}
        for field in data
        if before[field] != getattr(item, field)
    }
    if changes:
        archived = before.get("is_active") is True and item.is_active is False
        record_audit_event(
            actor=actor,
            restaurant=item.restaurant,
            action=(
                AuditEvent.Action.INVENTORY_ITEM_ARCHIVED
                if archived
                else AuditEvent.Action.INVENTORY_ITEM_UPDATED
            ),
            resource_type=AuditEvent.ResourceType.INVENTORY_ITEM,
            resource_id=item.pk,
            metadata={"changes": changes},
        )
    return item


@transaction.atomic
def create_movement(
    *,
    restaurant: Restaurant,
    item_id: int,
    recorded_by,
    movement_type: str,
    quantity_delta: Decimal,
    reference: str = "",
    notes: str = "",
) -> InventoryMovement:
    item = (
        InventoryItem.objects.select_for_update().filter(pk=item_id, restaurant=restaurant).first()
    )
    if item is None:
        raise NotFound()
    if not item.is_active:
        raise ValidationError({"item": "Archived inventory items cannot receive movements."})
    if quantity_delta == 0:
        raise ValidationError({"quantity_delta": "Movement quantity must be non-zero."})
    delta = signed_quantity(movement_type=movement_type, quantity_delta=quantity_delta)
    current_balance = InventoryMovement.objects.filter(item=item).aggregate(
        total=Sum("quantity_delta")
    )["total"] or Decimal("0.000")
    if current_balance + delta < 0:
        raise ValidationError({"quantity_delta": "Movement cannot make stock balance negative."})
    if (
        delta < 0
        and item.reorder_level is not None
        and current_balance > item.reorder_level >= current_balance + delta
    ):
        # Crossed the reorder level on this movement: tell the people who restock.
        from domain.notifications.services import notify_low_stock

        balance = current_balance + delta
        transaction.on_commit(lambda: notify_low_stock(item=item, balance=balance))
    movement = InventoryMovement.objects.create(
        item=item,
        movement_type=movement_type,
        quantity_delta=delta,
        recorded_by=recorded_by,
        reference=reference,
        notes=notes,
    )
    record_audit_event(
        actor=recorded_by,
        restaurant=restaurant,
        action=AuditEvent.Action.INVENTORY_MOVEMENT_RECORDED,
        resource_type=AuditEvent.ResourceType.INVENTORY_MOVEMENT,
        resource_id=movement.pk,
        metadata={
            "item_id": item.pk,
            "movement_type": movement.movement_type,
            "quantity_delta": str(movement.quantity_delta),
            "unit": item.unit,
        },
    )
    return movement
