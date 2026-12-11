"""Continue with Google: token verification and the /auth/google/ endpoint.

Tokens are signed here with a throwaway RSA key that stands in for Google's, so the
real signature, audience, issuer and expiry checks run without any network call.
"""

import time
from unittest import mock

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from infrastructure.authentication import google, totp

from domain.audit.models import AuditEvent
from domain.identity.models import User

CLIENT_ID = "test-client.apps.googleusercontent.com"
PRIVATE_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def id_token(**overrides):
    now = int(time.time())
    claims = {
        "iss": "https://accounts.google.com",
        "aud": CLIENT_ID,
        "sub": "google-123",
        "email": "Guest@Gmail.com",
        "email_verified": True,
        "given_name": "Ada",
        "family_name": "Guest",
        "iat": now,
        "exp": now + 3600,
    }
    claims.update(overrides)
    claims = {k: v for k, v in claims.items() if v is not None}
    return jwt.encode(claims, PRIVATE_KEY, algorithm="RS256", headers={"kid": "test"})


class FakeKeys:
    def get_signing_key_from_jwt(self, token):
        return mock.Mock(key=PRIVATE_KEY.public_key())


@override_settings(GOOGLE_OAUTH_CLIENT_IDS=[CLIENT_ID])
class GoogleTokenTests(TestCase):
    def setUp(self):
        patcher = mock.patch.object(google, "_keys", return_value=FakeKeys())
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_valid_token_gives_the_identity(self):
        identity = google.verify_id_token(id_token())
        self.assertEqual(identity.subject, "google-123")
        self.assertEqual(identity.email, "guest@gmail.com")
        self.assertTrue(identity.email_verified)
        self.assertEqual((identity.first_name, identity.last_name), ("Ada", "Guest"))

    def test_token_for_another_application_is_refused(self):
        with self.assertRaises(google.GoogleSignInError):
            google.verify_id_token(id_token(aud="someone-else.apps.googleusercontent.com"))

    def test_token_from_another_issuer_is_refused(self):
        with self.assertRaises(google.GoogleSignInError):
            google.verify_id_token(id_token(iss="https://evil.example.com"))

    def test_expired_token_is_refused(self):
        past = int(time.time()) - 7200
        with self.assertRaises(google.GoogleSignInError):
            google.verify_id_token(id_token(iat=past, exp=past + 600))

    def test_token_signed_with_another_key_is_refused(self):
        other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        forged = jwt.encode({"sub": "x", "aud": CLIENT_ID}, other, algorithm="RS256")
        with self.assertRaises(google.GoogleSignInError):
            google.verify_id_token(forged)

    @override_settings(GOOGLE_OAUTH_CLIENT_IDS=[])
    def test_unconfigured_sign_in_is_unavailable(self):
        with self.assertRaises(google.GoogleSignInUnavailable):
            google.verify_id_token(id_token())


@override_settings(GOOGLE_OAUTH_CLIENT_IDS=[CLIENT_ID])
class GoogleSignInAPITests(TestCase):
    def setUp(self):
        cache.clear()  # throttle counters
        patcher = mock.patch.object(google, "_keys", return_value=FakeKeys())
        patcher.start()
        self.addCleanup(patcher.stop)

    def sign_in(self, token=None, **body):
        return self.client.post(
            reverse("google-sign-in"),
            {"credential": token or id_token(), **body},
            content_type="application/json",
        )

    def test_first_sign_in_opens_a_verified_account_without_password(self):
        response = self.sign_in()
        self.assertEqual(response.status_code, 201)
        body = response.json()
        self.assertTrue(body["created"])
        self.assertEqual(body["user"]["email"], "guest@gmail.com")
        self.assertTrue(body["user"]["email_verified"])
        self.assertFalse(body["user"]["has_password"])
        user = User.objects.get(email="guest@gmail.com")
        self.assertFalse(user.has_usable_password())
        self.assertEqual(user.first_name, "Ada")
        me = self.client.get(reverse("me"), HTTP_AUTHORIZATION=f"Bearer {body['access']}")
        self.assertEqual(me.status_code, 200)
        event = AuditEvent.objects.get(action=AuditEvent.Action.LOGIN)
        self.assertEqual(event.metadata, {"method": "google", "new_account": True})

    def test_next_sign_in_uses_the_same_account(self):
        first = self.sign_in().json()
        again = self.sign_in()
        self.assertEqual(again.status_code, 200)
        self.assertFalse(again.json()["created"])
        self.assertEqual(again.json()["user"]["id"], first["user"]["id"])
        self.assertEqual(User.objects.count(), 1)

    def test_existing_password_account_is_linked_by_verified_email(self):
        user = User.objects.create_user("guest@gmail.com", "Complex-password-123")
        response = self.sign_in()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["user"]["id"], user.pk)
        user.refresh_from_db()
        self.assertEqual(user.google_subject, "google-123")
        self.assertIsNotNone(user.email_verified_at)
        self.assertTrue(user.check_password("Complex-password-123"))

    def test_unverified_google_email_cannot_open_or_link_an_account(self):
        User.objects.create_user("guest@gmail.com", "Complex-password-123")
        response = self.sign_in(id_token(email_verified=False))
        self.assertEqual(response.status_code, 403)
        self.assertIsNone(User.objects.get(email="guest@gmail.com").google_subject)

    def test_email_linked_to_another_google_account_is_refused(self):
        User.objects.create_user("guest@gmail.com", None, google_subject="google-999")
        self.assertEqual(self.sign_in().status_code, 403)

    def test_deactivated_and_administrator_accounts_are_refused(self):
        User.objects.create_user(
            "guest@gmail.com", None, google_subject="google-123", is_active=False
        )
        self.assertEqual(self.sign_in().status_code, 403)
        User.objects.create_user("admin@gmail.com", "Complex-password-123", is_staff=True)
        self.assertEqual(
            self.sign_in(id_token(sub="google-admin", email="admin@gmail.com")).status_code, 403
        )

    def test_two_step_verification_still_asks_for_the_code(self):
        secret = totp.new_secret()
        User.objects.create_user(
            "guest@gmail.com",
            None,
            google_subject="google-123",
            totp_secret=secret,
            two_factor_enabled=True,
        )
        missing = self.sign_in()
        self.assertEqual(missing.status_code, 400)
        self.assertIn("otp", missing.json())
        self.assertEqual(self.sign_in(otp="000000").status_code, 400)
        self.assertEqual(self.sign_in(otp=totp.code_for(secret)).status_code, 200)

    def test_bad_token_is_reported_on_the_credential(self):
        response = self.sign_in("not-a-token")
        self.assertEqual(response.status_code, 400)
        self.assertIn("credential", response.json())

    @override_settings(GOOGLE_OAUTH_CLIENT_IDS=[])
    def test_unconfigured_sign_in_answers_503_and_status_hides_the_button(self):
        self.assertEqual(self.sign_in().status_code, 503)
        self.assertEqual(self.client.get("/api/v1/platform/status/").json()["google_client_id"], "")

    def test_status_gives_the_frontend_the_client_id(self):
        self.assertEqual(
            self.client.get("/api/v1/platform/status/").json()["google_client_id"], CLIENT_ID
        )
