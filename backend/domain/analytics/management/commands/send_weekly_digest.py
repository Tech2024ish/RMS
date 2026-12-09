"""
Email each restaurant's owner and managers a summary of the last seven days.

Only people who switched on "Weekly performance digest" receive it. Schedule it
for Monday morning, for example with cron:

    0 7 * * 1  python manage.py send_weekly_digest
"""

from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from domain.analytics import services
from domain.identity.constants import wants_notification
from domain.notifications.services import send_email
from domain.reservations.models import Reservation
from domain.restaurants.models import Restaurant, RestaurantMembership


class Command(BaseCommand):
    help = "Send the weekly performance digest to restaurant leaders who asked for it."

    def handle(self, *args, **options):
        end = timezone.localdate() - timedelta(days=1)
        start = end - timedelta(days=6)
        sent = 0
        for restaurant in Restaurant.objects.filter(is_active=True).select_related("owner"):
            leaders = [restaurant.owner] + [
                m.user
                for m in RestaurantMembership.objects.filter(
                    restaurant=restaurant, role=RestaurantMembership.Role.MANAGER
                ).select_related("user")
            ]
            recipients = [
                p.email for p in leaders if p.is_active and wants_notification(p, "digest")
            ]
            if not recipients:
                continue
            summary = services.financial_summary(
                restaurant=restaurant, start_date=start, end_date=end
            )
            bookings = Reservation.objects.filter(
                restaurant=restaurant,
                reservation_date__range=(start, end),
            ).exclude(status=Reservation.Status.CANCELLED)
            send_email(
                f"{restaurant.name}: your week {start:%d %b} – {end:%d %b}",
                [
                    f"Orders: {summary['order_count']}",
                    f"Sales: {summary['total_order_value']} {restaurant.currency}",
                    f"Collected (after refunds): {summary['total_amount_paid']} {restaurant.currency}",
                    f"Still to collect: {summary['total_outstanding']} {restaurant.currency}",
                    f"Table bookings: {bookings.count()}",
                ],
                recipients,
            )
            sent += 1
        self.stdout.write(f"Sent {sent} digest(s) for {start} to {end}.")
