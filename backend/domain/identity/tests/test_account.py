import re
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from django.core import mail
from django.test import TestCase, override_settings
from django.utils import timezone
from infrastructure.authentication import totp
from rest_framework_simplejwt.tokens import RefreshToken

from domain.audit.models import AuditEvent
from domain.identity.models import User

PASSWORD = "Secure-password-123"


def bearer(user):
    return {"HTTP_AUTHORIZATION": f"Bearer {RefreshToken.for_user(user).access_token}"}


def link_params(message, path):
    link = re.search(rf"(http\S+{path}\?\S+)", message).group(1)
    query = parse_qs(urlparse(link).query)
    return {"uid": query["uid"][0], "token": query["token"][0]}


class ProfileTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            "person@example.com", PASSWORD, first_name="Ann", email_verified_at=timezone.now()
        )
        User.objects.create_user("taken@example.com", PASSWORD)

    def patch(self, body, user=None):
        return self.client.patch(
            "/api/v1/auth/me/", body, content_type="application/json", **bearer(user or self.user)
        )

    def test_names_change_without_password(self):
        response = self.patch({"first_name": "Anne", "last_name": "Mukamana"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["first_name"], "Anne")
        self.user.refresh_from_db()
        self.assertEqual(self.user.last_name, "Mukamana")
        event = AuditEvent.objects.get(action=AuditEvent.Action.PROFILE_UPDATED)
        self.assertEqual(event.metadata, {"fields": ["first_name", "last_name"]})

    def test_email_change_needs_password_and_is_verified_again(self):
        self.user.email_verified_at = self.user.date_joined
        self.user.save()
        self.assertEqual(self.patch({"email": "new@example.com"}).status_code, 400)
        self.assertEqual(
            self.patch({"email": "taken@example.com", "current_password": PASSWORD}).status_code,
            400,
        )
        with self.captureOnCommitCallbacks(execute=True):
            response = self.patch({"email": "New@Example.com", "current_password": PASSWORD})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["email"], "new@example.com")
        self.assertFalse(response.json()["email_verified"])
        self.assertEqual(mail.outbox[-1].to, ["new@example.com"])


class SessionRevokeTests(TestCase):
    def test_other_sessions_are_signed_out_and_this_one_gets_new_tokens(self):
        User.objects.create_user("person@example.com", PASSWORD, email_verified_at=timezone.now())
        tokens = self.client.post(
            "/api/v1/auth/token/", {"email": "person@example.com", "password": PASSWORD}
        ).json()
        other = self.client.post(
            "/api/v1/auth/token/", {"email": "person@example.com", "password": PASSWORD}
        ).json()
        response = self.client.post(
            "/api/v1/auth/sessions/revoke/",
            HTTP_AUTHORIZATION=f"Bearer {tokens['access']}",
        )
        self.assertEqual(response.status_code, 200)
        fresh = response.json()

        def refresh(token):
            return self.client.post("/api/v1/auth/token/refresh/", {"refresh": token}).status_code

        self.assertEqual(refresh(other["refresh"]), 401)
        self.assertEqual(refresh(tokens["refresh"]), 401)
        self.assertEqual(refresh(fresh["refresh"]), 200)


class EmailVerificationTests(TestCase):
    """Older emailed links keep working; new emails carry codes (see test_email_codes.py)."""

    def setUp(self):
        self.user = User.objects.create_user("new@example.com", PASSWORD)

    def test_older_confirmation_links_still_confirm_the_email(self):
        from django.utils.encoding import force_bytes
        from django.utils.http import urlsafe_base64_encode

        from domain.identity.services import email_verification_token

        params = {
            "uid": urlsafe_base64_encode(force_bytes(self.user.pk)),
            "token": email_verification_token.make_token(self.user),
        }
        response = self.client.post("/api/v1/auth/verify-email/confirm/", params)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["email_verified"])
        self.assertTrue(AuditEvent.objects.filter(action=AuditEvent.Action.EMAIL_VERIFIED))
        # Opening the link again is harmless.
        self.assertEqual(
            self.client.post("/api/v1/auth/verify-email/confirm/", params).status_code, 200
        )
        bad = self.client.post("/api/v1/auth/verify-email/confirm/", {**params, "token": "nope"})
        self.assertEqual(bad.status_code, 200)  # already confirmed: nothing to do

    @override_settings(EMAIL_CODE_RESEND_SECONDS=0)
    def test_signed_in_resend_sends_a_code_until_confirmed(self):
        with self.captureOnCommitCallbacks(execute=True):
            resend = self.client.post("/api/v1/auth/verify-email/request/", **bearer(self.user))
        self.assertEqual(resend.status_code, 200)
        self.assertEqual(len(mail.outbox), 1)
        self.assertRegex(mail.outbox[0].body, r"\b\d{6}\b")
        self.user.email_verified_at = self.user.date_joined
        self.user.save()
        again = self.client.post("/api/v1/auth/verify-email/request/", **bearer(self.user))
        self.assertEqual(again.status_code, 400)


class TwoFactorTests(TestCase):
    # The start of a 30-second TOTP step. The TOTP module reads this clock instead of the real
    # one, so a step boundary can never fall in the middle of a test.
    START = 60_000_000 * totp.STEP_SECONDS

    def setUp(self):
        self.user = User.objects.create_user(
            "person@example.com", PASSWORD, email_verified_at=timezone.now()
        )
        self.now = self.START
        clock = patch.object(totp, "time", SimpleNamespace(time=lambda: self.now))
        clock.start()
        self.addCleanup(clock.stop)

    def post(self, path, body=None):
        return self.client.post(
            f"/api/v1/auth/2fa/{path}/",
            body or {},
            content_type="application/json",
            **bearer(self.user),
        )

    def login(self, **extra):
        return self.client.post(
            "/api/v1/auth/token/", {"email": "person@example.com", "password": PASSWORD, **extra}
        )

    def enable(self):
        secret = self.post("setup").json()["secret"]
        response = self.post("enable", {"code": totp.code_for(secret)})
        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        return secret

    def test_setup_returns_an_authenticator_key(self):
        body = self.post("setup").json()
        self.assertTrue(body["otpauth_url"].startswith("otpauth://totp/RMS:person%40example.com?"))
        self.assertEqual(self.post("enable", {"code": "000000"}).status_code, 400)

    def test_sign_in_needs_a_fresh_code_once_enabled(self):
        secret = self.enable()
        self.assertTrue(self.user.two_factor_enabled)
        missing = self.login()
        self.assertEqual(missing.status_code, 400)
        self.assertIn("otp", missing.json())
        # The code used to enable it (same step: the clock has not moved) cannot be replayed.
        self.assertEqual(self.user.totp_last_step, totp.current_step(self.START))
        self.assertEqual(self.login(otp=totp.code_for(secret)).status_code, 400)
        # The next step's code is fresh and signs in, once.
        self.now += totp.STEP_SECONDS
        fresh = totp.code_for(secret)
        self.assertEqual(self.login(otp=fresh).status_code, 200)
        self.assertEqual(self.login(otp=fresh).status_code, 400)

    def test_wrong_password_is_reported_before_the_code(self):
        self.enable()
        response = self.client.post(
            "/api/v1/auth/token/", {"email": "person@example.com", "password": "wrong"}
        )
        self.assertEqual(response.status_code, 401)

    def test_disable_needs_password_and_code(self):
        secret = self.enable()
        self.user.totp_last_step = 0
        self.user.save()
        self.assertEqual(
            self.post("disable", {"password": "wrong", "code": totp.code_for(secret)}).status_code,
            400,
        )
        response = self.post("disable", {"password": PASSWORD, "code": totp.code_for(secret)})
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["two_factor_enabled"])
        self.assertEqual(self.login().status_code, 200)


class LanguagePreferenceTests(TestCase):
    URL = "/api/v1/auth/me/preferences/"

    def setUp(self):
        self.user = User.objects.create_user("lang@example.com", PASSWORD)

    def patch(self, body):
        return self.client.patch(
            self.URL, body, content_type="application/json", **bearer(self.user)
        )

    def test_unset_until_chosen(self):
        self.assertIsNone(self.client.get(self.URL, **bearer(self.user)).json()["language"])
        self.assertIsNone(
            self.client.get("/api/v1/auth/me/", **bearer(self.user)).json()["language"]
        )

    def test_choice_is_saved_and_returned_on_me(self):
        response = self.patch({"language": "rw"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["language"], "rw")
        self.assertEqual(
            self.client.get("/api/v1/auth/me/", **bearer(self.user)).json()["language"], "rw"
        )

    def test_other_preferences_keep_the_language(self):
        self.patch({"language": "fr"})
        self.patch({"cuisines": ["Rwandan"]})
        self.user.refresh_from_db()
        self.assertEqual(self.user.preferences["language"], "fr")
        self.assertEqual(self.user.preferences["cuisines"], ["Rwandan"])

    def test_unsupported_language_is_rejected(self):
        response = self.patch({"language": "de"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("language", response.json())
