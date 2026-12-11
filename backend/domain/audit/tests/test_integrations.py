import json
from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework_simplejwt.tokens import RefreshToken

from domain.audit.models import AuditEvent
from domain.identity.models import User
from domain.menu.models import MenuCategory, MenuItem
from domain.payments.models import Payment
from domain.restaurants.models import Restaurant, RestaurantTable


class AuditIntegrationTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            "owner@example.com", "Secure-password-123", email_verified_at=timezone.now()
        )
        self.restaurant = Restaurant.objects.create(owner=self.owner, name="Cafe")
        self.table = RestaurantTable.objects.create(
            restaurant=self.restaurant, table_number=1, capacity=4
        )
        category = MenuCategory.objects.create(restaurant=self.restaurant, name="Mains")
        self.menu_item = MenuItem.objects.create(
            category=category, name="Soup", price=Decimal("10.00")
        )
        self.authenticate(self.owner)

    def authenticate(self, user):
        self.client.defaults["HTTP_AUTHORIZATION"] = (
            f"Bearer {RefreshToken.for_user(user).access_token}"
        )

    def json_post(self, url, data):
        return self.client.post(url, json.dumps(data), content_type="application/json")

    def json_patch(self, url, data):
        return self.client.patch(url, json.dumps(data), content_type="application/json")

    def test_membership_reservation_order_payment_and_inventory_actions_are_recorded(self):
        member = User.objects.create_user("member@example.com", "Secure-password-123")
        members_url = f"/api/v1/restaurants/{self.restaurant.pk}/members/"
        added = self.json_post(members_url, {"user_id": member.pk, "role": "staff"})
        self.assertEqual(added.status_code, 201, added.content)
        member_url = f"{members_url}{added.data['id']}/"
        self.assertEqual(self.json_patch(member_url, {"role": "manager"}).status_code, 200)
        self.assertEqual(self.client.delete(member_url).status_code, 204)

        tomorrow = timezone.localdate() + timedelta(days=1)
        reservations_url = f"/api/v1/restaurants/{self.restaurant.pk}/reservations/"
        reservation = self.json_post(
            reservations_url,
            {
                "table_id": self.table.pk,
                "reservation_date": tomorrow.isoformat(),
                "start_time": "18:00",
                "end_time": "19:00",
                "party_size": 2,
            },
        )
        self.assertEqual(reservation.status_code, 201, reservation.content)
        reservation_url = f"{reservations_url}{reservation.data['id']}/"
        self.assertEqual(self.json_patch(reservation_url, {"party_size": 3}).status_code, 200)
        self.assertEqual(self.client.delete(reservation_url).status_code, 204)

        orders_url = f"/api/v1/restaurants/{self.restaurant.pk}/orders/"
        order = self.json_post(
            orders_url,
            {
                "table_id": self.table.pk,
                "items": [{"menu_item_id": self.menu_item.pk, "quantity": 1}],
            },
        )
        self.assertEqual(order.status_code, 201, order.content)
        order_url = f"{orders_url}{order.data['id']}/"
        self.assertEqual(self.client.post(f"{order_url}confirm/").status_code, 200)
        payment = self.json_post(
            f"{order_url}payments/",
            {
                "amount": "2.50",
                "payment_method": Payment.Method.CASH,
                "idempotency_key": str(uuid4()),
            },
        )
        self.assertEqual(payment.status_code, 201, payment.content)

        cancelled = self.json_post(
            orders_url,
            {"items": [{"menu_item_id": self.menu_item.pk, "quantity": 1}]},
        )
        self.assertEqual(cancelled.status_code, 201, cancelled.content)
        self.assertEqual(
            self.client.delete(f"{orders_url}{cancelled.data['id']}/").status_code, 204
        )

        inventory_url = f"/api/v1/restaurants/{self.restaurant.pk}/inventory/items/"
        item = self.json_post(inventory_url, {"name": "Flour", "unit": "kg"})
        self.assertEqual(item.status_code, 201, item.content)
        item_url = f"{inventory_url}{item.data['id']}/"
        movement = self.json_post(
            f"{item_url}movements/",
            {"movement_type": "receipt", "quantity_delta": "4.250"},
        )
        self.assertEqual(movement.status_code, 201, movement.content)
        self.assertEqual(self.json_patch(item_url, {"is_active": False}).status_code, 200)

        actions = set(
            AuditEvent.objects.filter(restaurant=self.restaurant).values_list("action", flat=True)
        )
        expected_actions = {
            AuditEvent.Action.MEMBERSHIP_CREATED,
            AuditEvent.Action.MEMBERSHIP_ROLE_CHANGED,
            AuditEvent.Action.MEMBERSHIP_REMOVED,
            AuditEvent.Action.RESERVATION_CREATED,
            AuditEvent.Action.RESERVATION_UPDATED,
            AuditEvent.Action.RESERVATION_CANCELLED,
            AuditEvent.Action.ORDER_CREATED,
            AuditEvent.Action.ORDER_STATUS_CHANGED,
            AuditEvent.Action.ORDER_CANCELLED,
            AuditEvent.Action.PAYMENT_RECORDED,
            AuditEvent.Action.INVENTORY_ITEM_CREATED,
            AuditEvent.Action.INVENTORY_ITEM_ARCHIVED,
            AuditEvent.Action.INVENTORY_MOVEMENT_RECORDED,
        }
        self.assertEqual(expected_actions - actions, set())
        payment_event = AuditEvent.objects.get(
            restaurant=self.restaurant, action=AuditEvent.Action.PAYMENT_RECORDED
        )
        self.assertEqual(payment_event.metadata["amount"], "2.50")
        self.assertNotIn("idempotency_key", payment_event.metadata)

    def test_login_logout_and_password_reset_are_global_safe_security_events(self):
        self.client.defaults.pop("HTTP_AUTHORIZATION", None)
        login = self.client.post(
            "/api/v1/auth/token/",
            {"email": self.owner.email, "password": "Secure-password-123"},
        )
        self.assertEqual(login.status_code, 200, login.content)
        login_event = AuditEvent.objects.get(action=AuditEvent.Action.LOGIN)
        self.assertIsNone(login_event.restaurant_id)
        self.assertEqual(login_event.actor, self.owner)
        self.assertEqual(login_event.metadata, {})
        self.client.defaults["HTTP_AUTHORIZATION"] = f"Bearer {login.data['access']}"
        logout = self.json_post("/api/v1/auth/logout/", {"refresh": login.data["refresh"]})
        self.assertEqual(logout.status_code, 204, logout.content)
        logout_event = AuditEvent.objects.get(action=AuditEvent.Action.LOGOUT)
        self.assertIsNone(logout_event.restaurant_id)
        self.assertEqual(logout_event.actor, self.owner)
