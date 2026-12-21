"""Email over Brevo's HTTPS API, for hosts that block the SMTP ports.

Render's free web services cannot reach ports 25, 465 and 587, so SMTP never connects there.
Set BREVO_API_KEY to use this backend (see config/settings/email.py).
Docs: https://developers.brevo.com/reference/send-transac-email
"""

import json
import urllib.error
import urllib.request
from email.utils import parseaddr

from django.conf import settings
from django.core.mail.backends.base import BaseEmailBackend

SEND_URL = "https://api.brevo.com/v3/smtp/email"


class BrevoError(Exception):
    """Brevo refused the email or could not be reached."""


def _address(value: str) -> dict:
    name, email = parseaddr(value)
    return {"email": email, "name": name} if name else {"email": email}


class EmailBackend(BaseEmailBackend):
    """Sends plain-text messages, which is all RMS sends; anything else is refused."""

    def send_messages(self, email_messages):
        sent = 0
        for message in email_messages:
            if not message.recipients():
                continue
            try:
                self._send(message)
            except BrevoError:
                if not self.fail_silently:
                    raise
            else:
                sent += 1
        return sent

    def _send(self, message):
        if message.attachments or getattr(message, "alternatives", None):
            raise BrevoError("Only plain-text emails without attachments are supported.")
        body = {
            "sender": _address(message.from_email),
            "subject": message.subject,
            "textContent": message.body,
        }
        for field in ("to", "cc", "bcc"):
            if getattr(message, field):
                body[field] = [_address(value) for value in getattr(message, field)]
        if message.reply_to:
            body["replyTo"] = _address(message.reply_to[0])
        request = urllib.request.Request(
            SEND_URL,
            data=json.dumps(body).encode(),
            method="POST",
            headers={
                "api-key": settings.BREVO_API_KEY,
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=settings.EMAIL_TIMEOUT):
                pass
        except urllib.error.HTTPError as exc:
            detail = exc.read()[:300].decode(errors="replace")
            raise BrevoError(f"Brevo answered {exc.code}: {detail}") from exc
        except (urllib.error.URLError, TimeoutError) as exc:
            raise BrevoError(f"Brevo could not be reached: {exc}") from exc
