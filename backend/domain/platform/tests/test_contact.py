from django.core.cache import cache
from django.test import TestCase
from rest_framework_simplejwt.tokens import RefreshToken

from domain.identity.models import User
from domain.platform.models import ContactMessage

CONTACT = "/api/v1/platform/contact/"
VALID = {
    "name": " Aline Uwase ",
    "email": "aline@example.com",
    "phone": "+250 788 000 111",
    "topic": "sales",
    "subject": "Three branches",
    "message": " Can one account manage three cafés? ",
    "language": "en",
}


class ContactFormTests(TestCase):
    def setUp(self):
        cache.clear()  # the rate limit is counted in the cache

    def send(self, data, **extra):
        return self.client.post(CONTACT, data, content_type="application/json", **extra)

    def test_anyone_can_send_a_message(self):
        response = self.send(VALID)

        self.assertEqual(response.status_code, 201, response.content)
        message = ContactMessage.objects.get()
        self.assertEqual(
            (message.name, message.message), ("Aline Uwase", "Can one account manage three cafés?")
        )
        self.assertEqual(message.status, ContactMessage.Status.NEW)

    def test_invalid_messages_are_refused(self):
        for change in (
            {"email": "not-an-email"},
            {"topic": "spam"},
            {"message": "   "},
            {"name": ""},
            {"phone": "call me"},
            {"message": "x" * 2001},
        ):
            with self.subTest(change=change):
                cache.clear()  # refused messages count towards the rate limit too
                self.assertEqual(self.send({**VALID, **change}).status_code, 400)
        self.assertFalse(ContactMessage.objects.exists())

    def test_one_address_is_limited_to_five_messages_an_hour(self):
        codes = [self.send(VALID, REMOTE_ADDR="203.0.113.9").status_code for _ in range(6)]

        self.assertEqual(codes, [201] * 5 + [429])
        self.assertEqual(self.send(VALID, REMOTE_ADDR="203.0.113.10").status_code, 201)


class AdminMessagesTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            "admin@example.com", "Secure-password-123", is_staff=True
        )
        self.user = User.objects.create_user("user@example.com", "Secure-password-123")
        self.message = ContactMessage.objects.create(
            name="Grace", email="grace@example.com", topic="support", message="Help"
        )

    def as_user(self, user):
        token = RefreshToken.for_user(user).access_token
        self.client.defaults["HTTP_AUTHORIZATION"] = f"Bearer {token}"

    def test_admins_list_mark_read_and_delete(self):
        self.as_user(self.admin)
        listed = self.client.get("/api/v1/admin/messages/").json()
        self.assertEqual([m["id"] for m in listed["results"]], [self.message.id])

        detail = f"/api/v1/admin/messages/{self.message.id}/"
        read = self.client.patch(detail, {"status": "read"}, content_type="application/json").json()
        self.assertEqual(read["status"], "read")
        self.assertIsNotNone(read["read_at"])
        self.assertEqual(self.client.get("/api/v1/admin/messages/?status=new").json()["count"], 0)

        unread = self.client.patch(
            detail, {"status": "new"}, content_type="application/json"
        ).json()
        self.assertIsNone(unread["read_at"])

        self.assertEqual(self.client.delete(detail).status_code, 204)
        self.assertFalse(ContactMessage.objects.exists())

    def test_other_users_cannot_read_messages(self):
        self.as_user(self.user)
        self.assertEqual(self.client.get("/api/v1/admin/messages/").status_code, 403)
        detail = f"/api/v1/admin/messages/{self.message.id}/"
        self.assertEqual(self.client.delete(detail).status_code, 403)
        self.assertTrue(ContactMessage.objects.exists())
