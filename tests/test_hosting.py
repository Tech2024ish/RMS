"""What hosting on Render, Neon and Vercel relies on (docs/architecture/hosting.md)."""

import io
import json
import urllib.error
from unittest.mock import patch

from config.settings.email import BREVO_BACKEND, CONSOLE_BACKEND, email_settings
from django.core.exceptions import ImproperlyConfigured
from django.core.mail import EmailMessage, get_connection, send_mail
from django.test import SimpleTestCase, TestCase, override_settings
from infrastructure.notifications.brevo import BrevoError

ENVIRONMENT = {"BREVO_API_KEY": "test-key", "DEFAULT_FROM_EMAIL": "RMS <rms@example.com>"}


class BrevoSettingsTests(SimpleTestCase):
    def test_an_api_key_selects_the_https_backend(self):
        settings = email_settings(ENVIRONMENT, fallback_backend=CONSOLE_BACKEND)
        self.assertEqual(settings["EMAIL_BACKEND"], BREVO_BACKEND)
        self.assertEqual(settings["BREVO_API_KEY"], "test-key")

    def test_a_missing_or_wrong_sender_and_two_providers_are_refused(self):
        for environment in (
            {"BREVO_API_KEY": "test-key"},
            {**ENVIRONMENT, "DEFAULT_FROM_EMAIL": "RMS rms@example.com"},
            {**ENVIRONMENT, "EMAIL_HOST": "smtp.example.com"},
        ):
            with self.subTest(environment=environment), self.assertRaises(ImproperlyConfigured):
                email_settings(environment, fallback_backend=CONSOLE_BACKEND)


@override_settings(EMAIL_BACKEND=BREVO_BACKEND, BREVO_API_KEY="test-key", EMAIL_TIMEOUT=5)
class BrevoBackendTests(SimpleTestCase):
    @patch("infrastructure.notifications.brevo.urllib.request.urlopen")
    def test_sends_the_message_as_json(self, urlopen):
        sent = send_mail("Your code", "123456", "RMS <rms@example.com>", ["guest@example.com"])

        self.assertEqual(sent, 1)
        request = urlopen.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.brevo.com/v3/smtp/email")
        self.assertEqual(request.get_header("Api-key"), "test-key")
        self.assertEqual(
            json.loads(request.data),
            {
                "sender": {"email": "rms@example.com", "name": "RMS"},
                "to": [{"email": "guest@example.com"}],
                "subject": "Your code",
                "textContent": "123456",
            },
        )

    def test_failures_raise_unless_silent(self):
        refused = urllib.error.HTTPError("u", 401, "no", {}, io.BytesIO(b'{"message":"bad key"}'))
        for failure in (refused, urllib.error.URLError("down"), TimeoutError()):
            with (
                self.subTest(failure=failure),
                patch(
                    "infrastructure.notifications.brevo.urllib.request.urlopen",
                    side_effect=failure,
                ),
            ):
                with self.assertRaises(BrevoError):
                    send_mail("s", "b", "rms@example.com", ["guest@example.com"])
                self.assertEqual(
                    send_mail(
                        "s", "b", "rms@example.com", ["guest@example.com"], fail_silently=True
                    ),
                    0,
                )

    def test_attachments_are_refused_rather_than_dropped(self):
        message = EmailMessage("s", "b", "rms@example.com", ["guest@example.com"])
        message.attach("a.txt", "text")
        with self.assertRaises(BrevoError):
            get_connection().send_messages([message])


class CrossOriginTests(TestCase):
    @override_settings(CORS_ALLOWED_ORIGINS=["https://rms.vercel.app"])
    def test_only_the_frontend_origin_may_call_the_api_and_read_file_names(self):
        allowed = self.client.get("/api/v1/me/", headers={"origin": "https://rms.vercel.app"})
        self.assertEqual(allowed["Access-Control-Allow-Origin"], "https://rms.vercel.app")
        self.assertEqual(allowed["Access-Control-Expose-Headers"], "Content-Disposition")

        other = self.client.get("/api/v1/me/", headers={"origin": "https://other.example"})
        self.assertNotIn("Access-Control-Allow-Origin", other)
