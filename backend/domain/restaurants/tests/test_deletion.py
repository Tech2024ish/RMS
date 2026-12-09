from datetime import date, time, timedelta
from decimal import Decimal
from uuid import uuid4

from django.test import TestCase
from rest_framework_simplejwt.tokens import RefreshToken

from domain.audit.models import AuditEvent
from domain.identity.models import User
from domain.inventory.models import InventoryItem, InventoryMovement
from domain.menu.models import MenuCategory, MenuItem
from domain.orders.models import Order
from domain.orders.services import create_order
from domain.payments.models import Payment
from domain.payments.services import create_payment
from domain.reservations.models import Reservation
from domain.restaurants.models import Restaurant, RestaurantMembership, RestaurantTable
from domain.restaurants.services import add_member

CONFLICT_DETAIL = (
    "This restaurant has financial, reservation, inventory, or audit history and cannot be "
    "deleted. Deactivate it instead by setting is_active to false."
)


class RestaurantDeletionTests(TestCase):
    """Regression: deleting a restaurant with protected history returned HTTP 500."""

    def setUp(self):
        self.owner = User.objects.create_user("owner@example.com", "Secure-password-123")
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Cafe")
        self.client.defaults["HTTP_AUTHORIZATION"] = (
            f"Bearer {RefreshToken.for_user(self.owner).access_token}"
        )
        self.url = f"/api/v1/restaurants/{self.restaurant.id}/"

    def assert_delete_refused(self, restaurant=None):
        restaurant = restaurant or self.restaurant
        response = self.client.delete(f"/api/v1/restaurants/{restaurant.id}/")
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json(), {"detail": CONFLICT_DETAIL})
        self.assertTrue(Restaurant.objects.filter(pk=restaurant.pk).exists())

    def test_restaurant_without_history_is_hard_deleted(self):
        RestaurantTable.objects.create(restaurant=self.restaurant, table_number=1, capacity=2)
        MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")

        self.assertEqual(self.client.delete(self.url).status_code, 204)
        self.assertFalse(Restaurant.objects.filter(pk=self.restaurant.pk).exists())
        self.assertFalse(RestaurantTable.objects.exists())

    def test_restaurant_with_payments_is_not_deleted_and_payments_survive(self):
        category = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        dish = MenuItem.objects.create(category=category, name="Soup", price=Decimal("8.00"))
        order = create_order(
            restaurant=self.restaurant,
            actor=self.owner,
            items=[{"menu_item_id": dish.pk, "quantity": 1}],
        )
        payment, _ = create_payment(
            restaurant=self.restaurant,
            order_id=order.pk,
            recorded_by=self.owner,
            amount=Decimal("8.00"),
            payment_method=Payment.Method.CASH,
            idempotency_key=uuid4(),
        )
        audit_count = AuditEvent.objects.count()

        self.assert_delete_refused()
        self.assertTrue(Payment.objects.filter(pk=payment.pk).exists())
        self.assertTrue(Order.objects.filter(pk=order.pk).exists())
        self.assertTrue(MenuItem.objects.filter(pk=dish.pk).exists())
        self.assertEqual(AuditEvent.objects.count(), audit_count)

    def test_payment_without_audit_history_still_blocks_deletion(self):
        order = Order.objects.create(restaurant=self.restaurant, total=Decimal("4.00"))
        Payment.objects.create(
            order=order,
            restaurant=self.restaurant,
            amount=Decimal("4.00"),
            payment_method=Payment.Method.CARD,
            idempotency_key=uuid4(),
            recorded_by=self.owner,
        )

        self.assert_delete_refused()
        self.assertEqual(Payment.objects.count(), 1)

    def test_each_kind_of_protected_history_blocks_deletion_on_its_own(self):
        def reservation(restaurant):
            table = RestaurantTable.objects.create(
                restaurant=restaurant, table_number=1, capacity=2
            )
            Reservation.objects.create(
                restaurant=restaurant,
                table=table,
                customer=self.owner,
                reservation_date=date.today() + timedelta(days=2),
                start_time=time(12, 0),
                end_time=time(13, 0),
                party_size=2,
            )

        def inventory_movement(restaurant):
            item = InventoryItem.objects.create(
                restaurant=restaurant, name="Rice", unit=InventoryItem.Unit.KILOGRAM
            )
            InventoryMovement.objects.create(
                item=item,
                movement_type=InventoryMovement.Type.RECEIPT,
                quantity_delta=Decimal("1.000"),
                recorded_by=self.owner,
            )

        def audit_event(restaurant):
            member = User.objects.create_user(
                f"member-{restaurant.pk}@example.com", "Secure-password-123"
            )
            add_member(
                restaurant=restaurant,
                user=member,
                role=RestaurantMembership.Role.STAFF,
                actor=self.owner,
            )

        for build_history in (reservation, inventory_movement, audit_event):
            with self.subTest(history=build_history.__name__):
                restaurant = Restaurant.objects.create(
                    owner=self.owner, name=f"Cafe {build_history.__name__}"
                )
                build_history(restaurant)
                self.assert_delete_refused(restaurant)

    def test_refused_restaurant_can_be_deactivated_instead(self):
        member = User.objects.create_user("member@example.com", "Secure-password-123")
        add_member(
            restaurant=self.restaurant,
            user=member,
            role=RestaurantMembership.Role.STAFF,
            actor=self.owner,
        )
        self.assert_delete_refused()

        response = self.client.patch(
            self.url, {"is_active": False}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 200)
        self.restaurant.refresh_from_db()
        self.assertFalse(self.restaurant.is_active)
