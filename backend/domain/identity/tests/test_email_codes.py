"""Emailed 6-digit codes: confirming a new account's email, and resetting a password."""

import re
from datetime import timedelta

from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from infrastructure.authentication import totp

from domain.identity.models import EmailCode, User

PASSWORD = "Complex-password-123"


def last_code():
    return re.search(r"\b(\d{6})\b", mail.outbox[-1].body).group(1)


class CodeTestCase(TestCase):
    def setUp(self):
        cache.clear()  # throttle counters

    def post(self, path, body):
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post(f"/api/v1/auth/{path}", body, content_type="application/json")

    def sign_in(self, email="new@example.com", password=PASSWORD):
        return self.post("token/", {"email": email, "password": password})

    def wrong(self, code):
        return "000000" if code != "000000" else "111111"


class RegistrationCodeTests(CodeTestCase):
    def register(self, email="new@example.com"):
        return self.post("register/", {"email": email, "password": PASSWORD, "first_name": "Ann"})

    def test_new_account_must_enter_the_emailed_code_before_signing_in(self):
        response = self.register()
        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.json()["verification_required"])
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("confirmation code", mail.outbox[0].subject)
        code = last_code()

        blocked = self.sign_in()
        self.assertEqual(blocked.status_code, 400)
        self.assertIn("email_unverified", blocked.json())

        verified = self.post("verify-email/code/", {"email": "NEW@example.com", "code": code})
        self.assertEqual(verified.status_code, 200)
        body = verified.json()
        self.assertTrue(body["user"]["email_verified"])
        self.assertIn("access", body)
        self.assertEqual(self.sign_in().status_code, 200)
        # A code works once.
        again = self.post("verify-email/code/", {"email": "new@example.com", "code": code})
        self.assertEqual(again.status_code, 400)

    def test_codes_are_stored_hashed(self):
        self.register()
        stored = EmailCode.objects.get()
        self.assertNotEqual(stored.code_hash, last_code())
        self.assertNotIn(last_code(), stored.code_hash)

    def test_five_wrong_codes_lock_the_code(self):
        self.register()
        code = last_code()
        for _ in range(5):
            wrong = self.post(
                "verify-email/code/", {"email": "new@example.com", "code": self.wrong(code)}
            )
            self.assertEqual(wrong.status_code, 400)
            self.assertIn("code", wrong.json())
        locked = self.post("verify-email/code/", {"email": "new@example.com", "code": code})
        self.assertEqual(locked.status_code, 400)
        self.assertIsNone(User.objects.get(email="new@example.com").email_verified_at)

    def test_expired_code_is_refused(self):
        self.register()
        EmailCode.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        response = self.post(
            "verify-email/code/", {"email": "new@example.com", "code": last_code()}
        )
        self.assertEqual(response.status_code, 400)

    def test_resend_replaces_the_code_but_waits_a_minute(self):
        self.register()
        first = last_code()
        self.assertEqual(
            self.post("verify-email/resend/", {"email": "new@example.com"}).status_code, 202
        )
        self.assertEqual(len(mail.outbox), 1)  # too soon: nothing sent
        EmailCode.objects.update(created_at=timezone.now() - timedelta(minutes=2))
        self.post("verify-email/resend/", {"email": "new@example.com"})
        self.assertEqual(len(mail.outbox), 2)
        old = self.post("verify-email/code/", {"email": "new@example.com", "code": first})
        if first != last_code():
            self.assertEqual(old.status_code, 400)
        new = self.post("verify-email/code/", {"email": "new@example.com", "code": last_code()})
        self.assertEqual(new.status_code, 200)

    def test_resend_and_verify_reveal_nothing_about_unknown_addresses(self):
        resend = self.post("verify-email/resend/", {"email": "nobody@example.com"})
        self.assertEqual(resend.status_code, 202)
        self.assertEqual(len(mail.outbox), 0)
        verify = self.post("verify-email/code/", {"email": "nobody@example.com", "code": "123456"})
        self.assertEqual(verify.status_code, 400)
        self.assertIn("code", verify.json())

    def test_blocked_sign_in_sends_a_fresh_code_when_the_last_one_is_old(self):
        self.register()
        EmailCode.objects.update(created_at=timezone.now() - timedelta(minutes=2))
        self.sign_in()
        self.assertEqual(len(mail.outbox), 2)

    def test_wrong_password_never_says_the_email_is_unconfirmed(self):
        self.register()
        response = self.sign_in(password="Wrong-password-000")
        self.assertEqual(response.status_code, 401)
        self.assertNotIn("email_unverified", response.json())

    def test_code_for_an_old_address_stops_working_after_an_email_change(self):
        self.register()
        code = last_code()
        User.objects.filter(email="new@example.com").update(email="changed@example.com")
        response = self.post("verify-email/code/", {"email": "changed@example.com", "code": code})
        self.assertEqual(response.status_code, 400)

    def test_two_step_accounts_confirm_but_sign_in_with_their_authenticator(self):
        self.register()
        User.objects.filter(email="new@example.com").update(
            two_factor_enabled=True, totp_secret=totp.new_secret()
        )
        response = self.post(
            "verify-email/code/", {"email": "new@example.com", "code": last_code()}
        )
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("access", response.json())

    def test_administrators_are_exempt(self):
        User.objects.create_user("admin@example.com", PASSWORD, is_staff=True)
        self.assertEqual(self.sign_in("admin@example.com").status_code, 200)

    @override_settings(EMAIL_VERIFICATION_REQUIRED=False)
    def test_requirement_can_be_switched_off(self):
        response = self.register()
        self.assertFalse(response.json()["verification_required"])
        self.assertEqual(self.sign_in().status_code, 200)


class PasswordResetCodeTests(CodeTestCase):
    def setUp(self):
        super().setUp()
        self.user = User.objects.create_user("person@example.com", PASSWORD)

    def request_code(self):
        self.post("password-reset/request/", {"email": "person@example.com"})
        return last_code()

    def reset(self, code, password="Reset-password-456", **extra):
        return self.post(
            "password-reset/confirm/",
            {"email": "person@example.com", "code": code, "new_password": password, **extra},
        )

    def test_reset_with_the_code_sets_the_password_and_confirms_the_email(self):
        code = self.request_code()
        self.assertIn("reset code", mail.outbox[0].subject)
        self.assertEqual(self.reset(code).status_code, 204)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("Reset-password-456"))
        self.assertIsNotNone(self.user.email_verified_at)
        self.assertEqual(self.sign_in("person@example.com", "Reset-password-456").status_code, 200)
        # The code cannot be used twice.
        self.assertEqual(self.reset(code, "Another-password-789").status_code, 400)

    def test_wrong_code_mismatch_and_weak_password_are_reported_on_their_fields(self):
        code = self.request_code()
        self.assertIn("code", self.reset(self.wrong(code)).json())
        mismatch = self.reset(code, new_password_confirm="Something-else-123")
        self.assertIn("new_password_confirm", mismatch.json())
        self.assertIn("new_password", self.reset(code, "123").json())
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(PASSWORD))

    def test_a_verification_code_cannot_reset_a_password(self):
        self.post("verify-email/resend/", {"email": "person@example.com"})
        self.assertEqual(self.reset(last_code()).status_code, 400)

    def test_unknown_address_gets_the_same_answer_and_no_email(self):
        known = self.post("password-reset/request/", {"email": "person@example.com"})
        unknown = self.post("password-reset/request/", {"email": "missing@example.com"})
        self.assertEqual(known.json(), unknown.json())
        self.assertEqual(len(mail.outbox), 1)
        response = self.post(
            "password-reset/confirm/",
            {
                "email": "missing@example.com",
                "code": "123456",
                "new_password": "Reset-password-456",
            },
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("code", response.json())
