from io import StringIO

from django.core import mail
from django.core.management import call_command
from django.test import TestCase

from domain.identity.models import User
from domain.restaurants.models import Restaurant


class WeeklyDigestTests(TestCase):
    def test_sent_only_to_people_who_asked(self):
        keen = User.objects.create_user(
            "keen@example.com", "x", preferences={"notifications": {"digest": True}}
        )
        quiet = User.objects.create_user("quiet@example.com", "x")
        Restaurant.objects.create(owner=keen, name="Keen Grill")
        Restaurant.objects.create(owner=quiet, name="Quiet Cafe")
        out = StringIO()
        call_command("send_weekly_digest", stdout=out)
        self.assertEqual([m.to for m in mail.outbox], [["keen@example.com"]])
        self.assertIn("Orders: 0", mail.outbox[0].body)
        self.assertIn("Sent 1 digest", out.getvalue())
