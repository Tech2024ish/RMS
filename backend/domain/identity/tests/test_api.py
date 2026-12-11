import re

from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode

from domain.audit.models import AuditEvent
from domain.identity.models import User


class IdentityAPITests(TestCase):
    password = "Complex-password-123"

    def create_user(self, email="person@example.com"):
        return User.objects.create_user(
            email,
            self.password,
            first_name="Person",
            last_name="Example",
            email_verified_at=timezone.now(),
        )

    def tokens(self, email="person@example.com", password=None):
        response = self.client.post(
            reverse("token-obtain-pair"), {"email": email, "password": password or self.password}
        )
        return response, response.json() if response.status_code == 200 else {}

    def auth(self, access):
        return {"HTTP_AUTHORIZATION": f"Bearer {access}"}

    def test_registration_normalizes_and_hides_password(self):
        response = self.client.post(
            reverse("register"),
            {"email": "New@EXAMPLE.com", "password": self.password, "first_name": "New"},
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["email"], "new@example.com")
        self.assertNotIn("password", response.json())
        self.assertTrue(User.objects.get(email="new@example.com").check_password(self.password))

    def test_invalid_and_duplicate_registration(self):
        self.assertEqual(
            self.client.post(
                reverse("register"), {"email": "invalid", "password": "123"}
            ).status_code,
            400,
        )
        self.create_user()
        self.assertEqual(
            self.client.post(
                reverse("register"), {"email": "PERSON@example.com", "password": self.password}
            ).status_code,
            400,
        )

    def test_weak_passwords_are_reported_on_the_password_field(self):
        # Regression: these errors came back as non_field_errors, which forms did not show.
        for password, message in (
            ("password123", "This password is too common."),
            ("12345678", "This password is entirely numeric."),
        ):
            with self.subTest(password=password):
                response = self.client.post(
                    reverse("register"), {"email": "new@example.com", "password": password}
                )
                self.assertEqual(response.status_code, 400)
                self.assertIn(message, response.json()["password"])
                self.assertNotIn("non_field_errors", response.json())
        self.assertEqual(User.objects.filter(email="new@example.com").count(), 0)

    def test_login_refresh_me_and_no_sensitive_data(self):
        self.create_user()
        response, tokens = self.tokens()
        self.assertEqual(response.status_code, 200)
        self.assertIn("access", tokens)
        refreshed = self.client.post(reverse("token-refresh"), {"refresh": tokens["refresh"]})
        self.assertEqual(refreshed.status_code, 200)
        me = self.client.get(reverse("me"), **self.auth(tokens["access"]))
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["email"], "person@example.com")
        self.assertNotIn("password", me.json())
        self.assertNotIn("token", me.json())
        login_event = AuditEvent.objects.get(action=AuditEvent.Action.LOGIN)
        self.assertIsNone(login_event.restaurant_id)
        self.assertEqual(login_event.actor.email, "person@example.com")
        self.assertEqual(login_event.metadata, {})

    def test_invalid_and_inactive_users_cannot_login(self):
        user = self.create_user()
        self.assertEqual(self.tokens(password="wrong-password")[0].status_code, 401)
        user.is_active = False
        user.save()
        self.assertEqual(self.tokens()[0].status_code, 401)
        self.assertFalse(AuditEvent.objects.exists())

    def test_me_requires_authentication(self):
        self.assertEqual(self.client.get(reverse("me")).status_code, 401)

    def test_logout_blacklists_refresh_token(self):
        self.create_user()
        _, tokens = self.tokens()
        response = self.client.post(
            reverse("logout"), {"refresh": tokens["refresh"]}, **self.auth(tokens["access"])
        )
        self.assertEqual(response.status_code, 204)
        self.assertEqual(
            self.client.post(reverse("token-refresh"), {"refresh": tokens["refresh"]}).status_code,
            401,
        )
        self.assertEqual(AuditEvent.objects.filter(action=AuditEvent.Action.LOGOUT).count(), 1)

    def test_change_password_revokes_tokens(self):
        self.create_user()
        _, tokens = self.tokens()
        response = self.client.post(
            reverse("change-password"),
            {"current_password": self.password, "new_password": "Changed-password-456"},
            **self.auth(tokens["access"]),
        )
        self.assertEqual(response.status_code, 204)
        changed_event = AuditEvent.objects.get(action=AuditEvent.Action.PASSWORD_CHANGED)
        self.assertIsNone(changed_event.restaurant_id)
        self.assertEqual(changed_event.actor.email, "person@example.com")
        self.assertEqual(changed_event.metadata, {})
        self.assertEqual(
            self.client.post(reverse("token-refresh"), {"refresh": tokens["refresh"]}).status_code,
            401,
        )
        self.assertEqual(self.tokens(password="Changed-password-456")[0].status_code, 200)

    def test_change_password_rejects_wrong_and_weak_password(self):
        self.create_user()
        _, tokens = self.tokens()
        headers = self.auth(tokens["access"])
        self.assertEqual(
            self.client.post(
                reverse("change-password"),
                {"current_password": "wrong", "new_password": "Changed-password-456"},
                **headers,
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                reverse("change-password"),
                {"current_password": self.password, "new_password": "123"},
                **headers,
            ).status_code,
            400,
        )

    def test_password_reset_does_not_enumerate_and_can_reset(self):
        self.create_user()
        with self.captureOnCommitCallbacks(execute=True):
            known = self.client.post(
                reverse("password-reset-request"), {"email": "person@example.com"}
            )
        unknown = self.client.post(
            reverse("password-reset-request"), {"email": "missing@example.com"}
        )
        self.assertEqual(known.status_code, unknown.status_code)
        self.assertEqual(known.json(), unknown.json())
        self.assertEqual(len(mail.outbox), 1)
        # The email carries a 6-digit code, entered on the same screen as the new password.
        code = re.search(r"\b(\d{6})\b", mail.outbox[0].body).group(1)
        response = self.client.post(
            reverse("password-reset-confirm"),
            {"email": "person@example.com", "code": code, "new_password": "Reset-password-456"},
        )
        self.assertEqual(response.status_code, 204)
        self.assertEqual(self.tokens(password="Reset-password-456")[0].status_code, 200)
        reset_event = AuditEvent.objects.get(action=AuditEvent.Action.PASSWORD_RESET)
        self.assertIsNone(reset_event.restaurant_id)
        self.assertEqual(reset_event.metadata, {})

    def test_password_reset_rejects_invalid_token(self):
        self.create_user()
        self.assertEqual(
            self.client.post(
                reverse("password-reset-confirm"),
                {"uid": "MQ", "token": "invalid", "new_password": "Reset-password-456"},
            ).status_code,
            400,
        )

    @override_settings(PASSWORD_RESET_TIMEOUT=-1)
    def test_password_reset_rejects_expired_token(self):
        user = self.create_user()
        response = self.client.post(
            reverse("password-reset-confirm"),
            {
                "uid": urlsafe_base64_encode(force_bytes(user.pk)),
                "token": default_token_generator.make_token(user),
                "new_password": "Reset-password-456",
            },
        )
        self.assertEqual(response.status_code, 400)


class PasswordConfirmationTests(TestCase):
    """The repeated password is optional, but when sent it must match."""

    password = "Complex-password-123"

    def test_registration_with_matching_confirmation(self):
        response = self.client.post(
            reverse("register"),
            {
                "email": "match@example.com",
                "password": self.password,
                "password_confirm": self.password,
            },
        )
        self.assertEqual(response.status_code, 201)
        self.assertNotIn("password_confirm", response.json())

    def test_registration_with_different_confirmation_is_refused(self):
        response = self.client.post(
            reverse("register"),
            {
                "email": "typo@example.com",
                "password": self.password,
                "password_confirm": "Complex-password-124",
            },
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("password_confirm", response.json())
        self.assertFalse(User.objects.filter(email="typo@example.com").exists())

    def test_password_reset_with_different_confirmation_is_refused(self):
        user = User.objects.create_user("reset@example.com", self.password)
        payload = {
            "uid": urlsafe_base64_encode(force_bytes(user.pk)),
            "token": default_token_generator.make_token(user),
            "new_password": "Reset-password-456",
        }
        refused = self.client.post(
            reverse("password-reset-confirm"),
            {**payload, "new_password_confirm": "Reset-password-457"},
        )
        self.assertEqual(refused.status_code, 400)
        self.assertIn("new_password_confirm", refused.json())
        user.refresh_from_db()
        self.assertTrue(user.check_password(self.password))
        accepted = self.client.post(
            reverse("password-reset-confirm"),
            {**payload, "new_password_confirm": "Reset-password-456"},
        )
        self.assertEqual(accepted.status_code, 204)

    def test_change_password_with_different_confirmation_is_refused(self):
        User.objects.create_user(
            "change@example.com", self.password, email_verified_at=timezone.now()
        )
        access = self.client.post(
            reverse("token-obtain-pair"), {"email": "change@example.com", "password": self.password}
        ).json()["access"]
        response = self.client.post(
            reverse("change-password"),
            {
                "current_password": self.password,
                "new_password": "Changed-password-789",
                "new_password_confirm": "nope",
            },
            HTTP_AUTHORIZATION=f"Bearer {access}",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("new_password_confirm", response.json())
