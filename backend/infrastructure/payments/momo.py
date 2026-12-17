"""MTN Mobile Money (MoMo) Collections API client.

Only what RMS checkout needs: an access token, "Request to Pay" (asks the guest's phone to
approve a payment) and its status. Credentials come from the environment (MOMO_* settings);
nothing here is stored in the database. Docs: https://momodeveloper.mtn.com/

The API answers:
  POST /collection/token/                       → {"access_token", "expires_in"}
  POST /collection/v1_0/requesttopay            → 202 Accepted (empty body)
  GET  /collection/v1_0/requesttopay/{ref}      → {"status": PENDING|SUCCESSFUL|FAILED, ...}
"""

import base64
import json
import logging
import re
import urllib.error
import urllib.request

from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

TOKEN_CACHE_KEY = "momo:collection-token"
# Renew the token a minute before MTN says it expires.
TOKEN_SAFETY_SECONDS = 60
TIMEOUT_SECONDS = 20


class MomoError(Exception):
    """MTN refused the request or could not be reached."""


def is_enabled() -> bool:
    return bool(settings.MOMO_SUBSCRIPTION_KEY and settings.MOMO_API_USER and settings.MOMO_API_KEY)


def _request(method, path, *, headers, body=None):
    url = settings.MOMO_BASE_URL.rstrip("/") + path
    data = json.dumps(body).encode() if body is not None else (b"" if method == "POST" else None)
    request = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={"Ocp-Apim-Subscription-Key": settings.MOMO_SUBSCRIPTION_KEY, **headers},
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return response.status, _json_or_none(response.read())
    except urllib.error.HTTPError as exc:
        detail = exc.read()[:300].decode(errors="replace")
        logger.warning("MoMo %s %s answered %s: %s", method, path, exc.code, detail)
        raise MomoError(f"MTN MoMo answered {exc.code}.") from exc
    except (urllib.error.URLError, TimeoutError) as exc:
        logger.warning("MoMo %s %s failed: %s", method, path, exc)
        raise MomoError("MTN MoMo could not be reached.") from exc


def _json_or_none(raw: bytes):
    """MTN's bodies are JSON, except "202 Accepted", which may carry a non-JSON body."""
    try:
        return json.loads(raw) if raw.strip() else None
    except ValueError:
        return None


def _clean_text(value: str) -> str:
    """MTN silently drops requests whose messages contain characters such as '#'
    (it answers 200 instead of 202 and never creates them), so keep plain text only."""
    return re.sub(r"[^0-9A-Za-z .,'-]", "", value).strip()[:160]


def _token() -> str:
    token = cache.get(TOKEN_CACHE_KEY)
    if token:
        return token
    credentials = f"{settings.MOMO_API_USER}:{settings.MOMO_API_KEY}".encode()
    _, body = _request(
        "POST",
        "/collection/token/",
        headers={"Authorization": "Basic " + base64.b64encode(credentials).decode()},
    )
    if not body or not body.get("access_token"):
        raise MomoError("MTN MoMo did not return an access token.")
    lifetime = int(body.get("expires_in") or 3600)
    cache.set(TOKEN_CACHE_KEY, body["access_token"], max(lifetime - TOKEN_SAFETY_SECONDS, 1))
    return body["access_token"]


def _auth_headers():
    return {
        "Authorization": "Bearer " + _token(),
        "X-Target-Environment": settings.MOMO_TARGET_ENVIRONMENT,
    }


def request_to_pay(
    *, reference_id, amount, currency, phone, external_id, payer_message, payee_note
):
    """Ask ``phone`` to approve a payment. MTN answers 202 and processes it in the background."""
    status, _ = _request(
        "POST",
        "/collection/v1_0/requesttopay",
        headers={
            **_auth_headers(),
            "X-Reference-Id": str(reference_id),
            "Content-Type": "application/json",
        },
        body={
            "amount": amount,
            "currency": currency,
            "externalId": _clean_text(external_id),
            "payer": {"partyIdType": "MSISDN", "partyId": phone},
            # MTN shows these on the payer's phone and statement.
            "payerMessage": _clean_text(payer_message),
            "payeeNote": _clean_text(payee_note),
        },
    )
    if status != 202:
        raise MomoError(f"MTN MoMo answered {status} instead of 202.")


def request_to_pay_status(reference_id) -> dict:
    """The request's state: {"status": "PENDING" | "SUCCESSFUL" | "FAILED", ...}."""
    _, body = _request(
        "GET", f"/collection/v1_0/requesttopay/{reference_id}", headers=_auth_headers()
    )
    return body or {}
