"""Checks Google ID tokens for "Continue with Google" (Google Identity Services).

The browser gets a signed ID token (a JWT) from Google and sends it to the API.
We verify it here, without a server-to-server call per sign-in: Google's public
signing keys are fetched once and cached (they rotate every few days), so this
scales with the number of API workers, not the number of sign-ins.

Configuration: settings.GOOGLE_OAUTH_CLIENT_IDS, the OAuth client IDs whose
tokens are accepted (from the GOOGLE_OAUTH_CLIENT_IDS environment variable).
"""

from dataclasses import dataclass

import jwt
from django.conf import settings

GOOGLE_CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_ISSUERS = ("accounts.google.com", "https://accounts.google.com")
# Allowance for clock differences between Google and this server.
CLOCK_SKEW_SECONDS = 60

_jwks_client = None


class GoogleSignInError(Exception):
    """The token is missing, forged, expired or issued for another application."""


class GoogleSignInUnavailable(Exception):
    """Google sign-in is not configured, or Google's keys could not be fetched."""


@dataclass(frozen=True)
class GoogleIdentity:
    subject: str
    email: str
    email_verified: bool
    first_name: str
    last_name: str


def client_ids() -> list[str]:
    return [cid for cid in getattr(settings, "GOOGLE_OAUTH_CLIENT_IDS", []) if cid]


def is_enabled() -> bool:
    return bool(client_ids())


def _keys() -> jwt.PyJWKClient:
    global _jwks_client
    if _jwks_client is None:
        _jwks_client = jwt.PyJWKClient(GOOGLE_CERTS_URL, cache_keys=True, lifespan=3600, timeout=5)
    return _jwks_client


def verify_id_token(credential: str) -> GoogleIdentity:
    audiences = client_ids()
    if not audiences:
        raise GoogleSignInUnavailable("Google sign-in is not configured.")
    if not credential:
        raise GoogleSignInError("The Google sign-in response is missing.")
    try:
        signing_key = _keys().get_signing_key_from_jwt(credential).key
    except jwt.PyJWKClientConnectionError as exc:
        raise GoogleSignInUnavailable("Google could not be reached. Try again.") from exc
    except jwt.PyJWTError as exc:
        raise GoogleSignInError("The Google sign-in response is not valid.") from exc
    try:
        claims = jwt.decode(
            credential,
            signing_key,
            algorithms=["RS256"],
            audience=audiences,
            leeway=CLOCK_SKEW_SECONDS,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise GoogleSignInError("The Google sign-in has expired. Try again.") from exc
    except jwt.PyJWTError as exc:
        raise GoogleSignInError("The Google sign-in response is not valid.") from exc
    if claims.get("iss") not in GOOGLE_ISSUERS:
        raise GoogleSignInError("The Google sign-in response is not valid.")
    email = str(claims.get("email") or "").strip().lower()
    if not email:
        raise GoogleSignInError("Your Google account did not share an email address.")
    return GoogleIdentity(
        subject=str(claims["sub"]),
        email=email,
        email_verified=claims.get("email_verified") in (True, "true"),
        first_name=str(claims.get("given_name") or "")[:150],
        last_name=str(claims.get("family_name") or "")[:150],
    )
