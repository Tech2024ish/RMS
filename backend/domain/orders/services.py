from collections import defaultdict
from decimal import Decimal

from django.apps import apps
from django.db import transaction
from django.db.models import Sum
from rest_framework.exceptions import NotFound, ValidationError

from domain.audit.models import AuditEvent
from domain.audit.services import record_audit_event
from domain.inventory.models import InventoryItem, InventoryMovement
from domain.inventory.services import create_movement
from domain.menu.models import MenuItem, MenuItemIngredient
from domain.menu.stock import in_stock
from domain.reservations.models import Reservation
from domain.restaurants.models import Restaurant, RestaurantTable

from .models import Order, OrderItem
from .state_machine import can_transition

EDITABLE_ITEM_STATUSES = (Order.Status.PENDING, Order.Status.CONFIRMED)


def _locked_order(*, restaurant: Restaurant, order_id: int) -> Order:
    order = Order.objects.select_for_update().filter(pk=order_id, restaurant=restaurant).first()
    if order is None:
        raise NotFound()
    return order


def _ensure_items_editable(order: Order) -> None:
    if order.status not in EDITABLE_ITEM_STATUSES:
        raise ValidationError("Order items can only change while an order is pending or confirmed.")
    if _has_recorded_payments(order):
        raise ValidationError("Order items cannot change after a payment has been recorded.")


def _has_recorded_payments(order: Order) -> bool:
    payment_model = apps.get_model("payments", "Payment")
    return payment_model.objects.filter(order_id=order.pk).exists()


def _holds_money(order: Order) -> bool:
    """True while the restaurant keeps money for the order (payments not fully refunded)."""
    payment_model = apps.get_model("payments", "Payment")
    refund_model = apps.get_model("payments", "Refund")
    paid = payment_model.objects.filter(order_id=order.pk).aggregate(t=Sum("amount"))["t"] or 0
    refunded = refund_model.objects.filter(order_id=order.pk).aggregate(t=Sum("amount"))["t"] or 0
    return paid - refunded > 0


def _recalculate_totals(order: Order) -> Order:
    subtotal = sum(
        OrderItem.objects.filter(order=order).values_list("line_total", flat=True),
        start=Decimal("0.00"),
    )
    order.subtotal = subtotal
    order.total = subtotal
    order.save(update_fields=["subtotal", "total", "updated_at"])
    return order


@transaction.atomic
def create_order(
    *,
    restaurant: Restaurant,
    actor,
    customer=None,
    table_id=None,
    reservation_id=None,
    notes="",
    items,
) -> Order:
    if not items:
        raise ValidationError({"items": "An order must contain at least one item."})
    if not restaurant.is_active:
        raise ValidationError("Orders cannot be created for an inactive restaurant.")

    reservation = None
    if reservation_id is not None:
        reservation = (
            Reservation.objects.select_for_update()
            .filter(pk=reservation_id, restaurant=restaurant)
            .first()
        )
        if reservation is None:
            raise ValidationError({"reservation_id": "Invalid reservation for this restaurant."})
        if reservation.table.restaurant_id != restaurant.pk:
            raise ValidationError(
                {"reservation_id": "Reservation table does not match its restaurant."}
            )
        if table_id is None:
            table_id = reservation.table.pk
        elif table_id != reservation.table.pk:
            raise ValidationError({"table_id": "Table must match the selected reservation."})

    table = None
    if table_id is not None:
        table = (
            RestaurantTable.objects.select_for_update()
            .filter(pk=table_id, restaurant=restaurant)
            .first()
        )
        if table is None:
            raise ValidationError({"table_id": "Invalid table for this restaurant."})
        if table.status == RestaurantTable.Status.INACTIVE:
            raise ValidationError({"table_id": "Inactive tables cannot accept new orders."})

    menu_item_ids = sorted({item["menu_item_id"] for item in items})
    locked_items = list(
        MenuItem.objects.select_for_update()
        .select_related("category")
        .filter(pk__in=menu_item_ids, category__restaurant=restaurant)
        .order_by("pk")
    )
    items_by_id = {item.pk: item for item in locked_items}

    order = Order.objects.create(
        restaurant=restaurant,
        table=table,
        reservation=reservation,
        customer=customer,
        notes=notes,
    )
    for requested_item in items:
        menu_item = items_by_id.get(requested_item["menu_item_id"])
        if not _orderable(menu_item):
            raise ValidationError(
                {"items": "Each item must be available in this restaurant's active menu."}
            )
        _create_item(order=order, menu_item=menu_item, quantity=requested_item["quantity"])
    order = _recalculate_totals(order)
    record_audit_event(
        actor=actor,
        restaurant=restaurant,
        action=AuditEvent.Action.ORDER_CREATED,
        resource_type=AuditEvent.ResourceType.ORDER,
        resource_id=order.pk,
        metadata={
            "status": order.status,
            "total": str(order.total),
            "table_id": table.pk if table is not None else None,
            "reservation_id": reservation.pk if reservation is not None else None,
            "item_count": len(items),
        },
    )
    return order


def _orderable(menu_item):
    """A dish guests can order: on sale with its linked stock in stock, not hidden by an
    admin, in an active category."""
    return (
        menu_item is not None
        and in_stock(menu_item)
        and menu_item.hidden_by_admin_at is None
        and menu_item.category.is_active
    )


def _create_item(*, order: Order, menu_item: MenuItem, quantity: int) -> OrderItem:
    if quantity <= 0:
        raise ValidationError({"quantity": "Quantity must be greater than zero."})
    unit_price = menu_item.price
    return OrderItem.objects.create(
        order=order,
        menu_item=menu_item,
        item_name=menu_item.name,
        unit_price=unit_price,
        quantity=quantity,
        line_total=unit_price * Decimal(quantity),
    )


def _use_stock(*, order: Order, actor) -> None:
    """A completed order uses up the stock its dishes are made from.

    Per active linked stock item: servings ordered x the amount one serving uses. Stock never
    goes below zero: when less is on hand, what is left is used and the shortfall is noted.
    """
    servings = dict(
        OrderItem.objects.filter(order=order, menu_item__isnull=False)
        .values("menu_item_id")
        .annotate(total=Sum("quantity"))
        .values_list("menu_item_id", "total")
    )
    needed: dict[int, Decimal] = defaultdict(Decimal)
    links = MenuItemIngredient.objects.filter(
        menu_item_id__in=servings,
        inventory_item__restaurant_id=order.restaurant_id,
        inventory_item__is_active=True,
    )
    for menu_item_id, stock_id, amount in links.values_list(
        "menu_item_id", "inventory_item_id", "quantity"
    ):
        needed[stock_id] += amount * servings[menu_item_id]
    # Lock in id order so two orders completing at once cannot deadlock.
    for stock_id in sorted(needed):
        InventoryItem.objects.select_for_update().get(pk=stock_id)
        on_hand = InventoryMovement.objects.filter(item_id=stock_id).aggregate(
            total=Sum("quantity_delta")
        )["total"] or Decimal("0")
        used = min(needed[stock_id], max(on_hand, Decimal("0")))
        if used <= 0:
            continue
        short = needed[stock_id] - used
        create_movement(
            restaurant=order.restaurant,
            item_id=stock_id,
            recorded_by=actor,
            movement_type=InventoryMovement.Type.ISSUE,
            quantity_delta=used,
            reference=f"Order #{order.pk}",
            notes=f"Used by a completed order; {short.normalize():f} more was needed."
            if short
            else "Used by a completed order.",
        )


@transaction.atomic
def update_order(*, restaurant: Restaurant, order_id: int, data: dict, actor) -> Order:
    order = _locked_order(restaurant=restaurant, order_id=order_id)
    if order.status in (Order.Status.CANCELLED, Order.Status.COMPLETED):
        raise ValidationError("Terminal orders cannot be modified.")
    fields = []
    target_status = data.get("status")
    previous_status = order.status
    if target_status is not None:
        if target_status == Order.Status.CANCELLED and _holds_money(order):
            raise ValidationError(
                "Orders with recorded payments cannot be cancelled. Refund the payments first."
            )
        if not can_transition(order.status, target_status):
            raise ValidationError(
                {"status": f"Cannot transition order from {order.status} to {target_status}."}
            )
        order.status = target_status
        fields.append("status")
    if "notes" in data:
        order.notes = data["notes"]
        fields.append("notes")
    if fields:
        order.save(update_fields=[*fields, "updated_at"])
    if order.status == Order.Status.COMPLETED and previous_status != Order.Status.COMPLETED:
        _use_stock(order=order, actor=actor)
    if order.status != previous_status:
        cancelled = order.status == Order.Status.CANCELLED
        record_audit_event(
            actor=actor,
            restaurant=restaurant,
            action=(
                AuditEvent.Action.ORDER_CANCELLED
                if cancelled
                else AuditEvent.Action.ORDER_STATUS_CHANGED
            ),
            resource_type=AuditEvent.ResourceType.ORDER,
            resource_id=order.pk,
            metadata={"from_status": previous_status, "to_status": order.status},
        )
        if order.customer is not None and order.customer.pk != actor.pk:
            from domain.notifications.services import notify_order_status

            transaction.on_commit(lambda: notify_order_status(order=order))
    return order


def cancel_order(*, restaurant: Restaurant, order_id: int, actor) -> Order:
    return update_order(
        restaurant=restaurant,
        order_id=order_id,
        data={"status": Order.Status.CANCELLED},
        actor=actor,
    )


def transition_order(*, restaurant: Restaurant, order_id: int, target_status: str, actor) -> Order:
    """Apply one validated lifecycle transition while holding the order row lock."""
    return update_order(
        restaurant=restaurant, order_id=order_id, data={"status": target_status}, actor=actor
    )


@transaction.atomic
def add_order_item(
    *, restaurant: Restaurant, order_id: int, menu_item_id: int, quantity: int
) -> OrderItem:
    order = _locked_order(restaurant=restaurant, order_id=order_id)
    _ensure_items_editable(order)
    menu_item = (
        MenuItem.objects.select_for_update()
        .select_related("category")
        .filter(pk=menu_item_id, category__restaurant=restaurant)
        .first()
    )
    if not _orderable(menu_item):
        raise ValidationError({"menu_item_id": "Invalid or unavailable item for this restaurant."})
    order_item = _create_item(order=order, menu_item=menu_item, quantity=quantity)
    _recalculate_totals(order)
    return order_item


@transaction.atomic
def update_order_item(
    *, restaurant: Restaurant, order_id: int, item_id: int, quantity: int
) -> OrderItem:
    order = _locked_order(restaurant=restaurant, order_id=order_id)
    _ensure_items_editable(order)
    order_item = OrderItem.objects.select_for_update().filter(order=order, pk=item_id).first()
    if order_item is None:
        raise NotFound()
    if quantity <= 0:
        raise ValidationError({"quantity": "Quantity must be greater than zero."})
    order_item.quantity = quantity
    order_item.line_total = order_item.unit_price * Decimal(quantity)
    order_item.save(update_fields=["quantity", "line_total", "updated_at"])
    _recalculate_totals(order)
    return order_item


@transaction.atomic
def remove_order_item(*, restaurant: Restaurant, order_id: int, item_id: int) -> None:
    order = _locked_order(restaurant=restaurant, order_id=order_id)
    _ensure_items_editable(order)
    order_item = OrderItem.objects.select_for_update().filter(order=order, pk=item_id).first()
    if order_item is None:
        raise NotFound()
    if OrderItem.objects.filter(order=order).count() <= 1:
        raise ValidationError("An order must contain at least one item.")
    order_item.delete()
    _recalculate_totals(order)
