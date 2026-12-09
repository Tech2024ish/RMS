from config.settings.email import CONSOLE_BACKEND, SMTP_BACKEND, email_settings
from django.core.exceptions import ImproperlyConfigured
from django.test import SimpleTestCase


class EmailSettingsTests(SimpleTestCase):
    def test_without_a_mail_server_development_prints_to_the_log(self):
        settings = email_settings({}, fallback_backend=CONSOLE_BACKEND)
        self.assertEqual(settings["EMAIL_BACKEND"], CONSOLE_BACKEND)

    def test_a_mail_server_turns_on_real_smtp_with_tls_on_587(self):
        settings = email_settings(
            {
                "EMAIL_HOST": "smtp.example.com",
                "EMAIL_HOST_USER": "rms@example.com",
                "EMAIL_HOST_PASSWORD": "app-password",
                "DEFAULT_FROM_EMAIL": "RMS <rms@example.com>",
            },
            fallback_backend=CONSOLE_BACKEND,
        )
        self.assertEqual(settings["EMAIL_BACKEND"], SMTP_BACKEND)
        self.assertEqual(settings["EMAIL_PORT"], 587)
        self.assertTrue(settings["EMAIL_USE_TLS"])
        self.assertFalse(settings["EMAIL_USE_SSL"])
        self.assertEqual(settings["DEFAULT_FROM_EMAIL"], "RMS <rms@example.com>")

    def test_ssl_defaults_to_port_465(self):
        settings = email_settings(
            {
                "EMAIL_HOST": "smtp.example.com",
                "EMAIL_USE_SSL": "true",
                "DEFAULT_FROM_EMAIL": "rms@example.com",
            },
            fallback_backend=CONSOLE_BACKEND,
        )
        self.assertEqual(settings["EMAIL_PORT"], 465)
        self.assertFalse(settings["EMAIL_USE_TLS"])

    def test_incomplete_configuration_is_refused(self):
        for environment in (
            {"EMAIL_HOST": "smtp.example.com"},
            {"EMAIL_HOST": "h", "DEFAULT_FROM_EMAIL": "a@b.c", "EMAIL_HOST_USER": "only-user"},
            {
                "EMAIL_HOST": "h",
                "DEFAULT_FROM_EMAIL": "a@b.c",
                "EMAIL_USE_TLS": "true",
                "EMAIL_USE_SSL": "true",
            },
        ):
            with self.subTest(environment=environment), self.assertRaises(ImproperlyConfigured):
                email_settings(environment, fallback_backend=CONSOLE_BACKEND)

    def test_a_sender_without_angle_brackets_is_refused(self):
        base = {
            "EMAIL_HOST": "smtp.example.com",
            "EMAIL_HOST_USER": "u",
            "EMAIL_HOST_PASSWORD": "p",
        }
        with self.assertRaises(ImproperlyConfigured):
            email_settings(
                {**base, "DEFAULT_FROM_EMAIL": "RMS rms@example.com"},
                fallback_backend=CONSOLE_BACKEND,
            )
        for sender in ("RMS <rms@example.com>", "rms@example.com", '"RMS Team" <rms@example.com>'):
            with self.subTest(sender=sender):
                settings = email_settings(
                    {**base, "DEFAULT_FROM_EMAIL": sender}, fallback_backend=CONSOLE_BACKEND
                )
                self.assertEqual(settings["DEFAULT_FROM_EMAIL"], sender)
