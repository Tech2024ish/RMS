import os
from datetime import timedelta
from pathlib import Path

from .email import SMTP_BACKEND, email_settings
from .production_validation import read_environment_integer

BASE_DIR = Path(__file__).resolve().parents[3]
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "unsafe-development-key-change-me")
DEBUG = os.environ.get("DJANGO_DEBUG", "false").lower() == "true"
ALLOWED_HOSTS = [
    host.strip() for host in os.environ.get("DJANGO_ALLOWED_HOSTS", "").split(",") if host.strip()
]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    "domain.identity",
    "domain.restaurants",
    "domain.menu",
    "domain.tables",
    "domain.reservations",
    "domain.orders",
    "domain.payments",
    "domain.inventory",
    "domain.analytics",
    "domain.audit",
    "domain.platform",
    "domain.customers",
]
MIDDLEWARE = [
    "common.middleware.RequestIDMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "domain.platform.middleware.MaintenanceModeMiddleware",
]
ROOT_URLCONF = "config.urls"
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ]
        },
    }
]
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

DATABASES = {
    "default": {
        "ENGINE": os.environ.get("DB_ENGINE", "django.db.backends.postgresql"),
        "NAME": os.environ.get("POSTGRES_DB", "rms"),
        "USER": os.environ.get("POSTGRES_USER", "restaurant"),
        "PASSWORD": os.environ.get("POSTGRES_PASSWORD", ""),
        "HOST": os.environ.get("POSTGRES_HOST", "localhost"),
        "PORT": os.environ.get("POSTGRES_PORT", "5432"),
        "CONN_MAX_AGE": read_environment_integer(os.environ, "DB_CONN_MAX_AGE", 0, minimum=0),
        "CONN_HEALTH_CHECKS": True,
    }
}
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]
AUTH_USER_MODEL = "identity.User"
LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True
STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
SECURE_REFERRER_POLICY = "same-origin"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAuthenticated",),
    "DEFAULT_PAGINATION_CLASS": "common.pagination.StandardResultsSetPagination",
    "PAGE_SIZE": 25,
    "EXCEPTION_HANDLER": "common.exceptions.api_exception_handler",
    # Per-client limits for views that opt in with ScopedRateThrottle.
    "DEFAULT_THROTTLE_RATES": {
        "contact": "5/hour",
        "google_sign_in": "30/minute",
        # Emailed 6-digit codes: checking them (each code also locks after 5 wrong tries)
        # and sending them (each address also waits a minute between codes).
        "email_code": "20/minute",
        "email_send": "10/minute",
        # "Pay with MoMo": each request sends a prompt to a phone.
        "momo_request": "10/minute",
    },
}

# New accounts must confirm their email with an emailed 6-digit code before signing in.
# Set EMAIL_VERIFICATION_REQUIRED=false to let people in before confirming (e.g. for the
# frontend integration tests, which cannot read email).
EMAIL_VERIFICATION_REQUIRED = os.environ.get("EMAIL_VERIFICATION_REQUIRED", "true").lower() not in (
    "0",
    "false",
    "no",
)
EMAIL_CODE_TTL_MINUTES = 15
EMAIL_CODE_MAX_ATTEMPTS = 5
EMAIL_CODE_RESEND_SECONDS = 60

# "Continue with Google": OAuth client IDs (Google Cloud console → Credentials) whose ID
# tokens are accepted, comma-separated. The first one is given to the web frontend through
# /platform/status/. Leave empty to turn Google sign-in off.
GOOGLE_OAUTH_CLIENT_IDS = [
    cid.strip() for cid in os.environ.get("GOOGLE_OAUTH_CLIENT_IDS", "").split(",") if cid.strip()
]
# MTN Mobile Money (MoMo) Collections, for "Pay with MoMo" at checkout. Create the API user
# and key on https://momodeveloper.mtn.com (see .env.example). Leave the keys empty to hide
# the MoMo option. MOMO_CURRENCY overrides the restaurant currency: the sandbox only accepts EUR.
MOMO_BASE_URL = os.environ.get("MOMO_BASE_URL", "https://sandbox.momodeveloper.mtn.com")
MOMO_TARGET_ENVIRONMENT = os.environ.get("MOMO_TARGET_ENVIRONMENT", "sandbox")
MOMO_SUBSCRIPTION_KEY = os.environ.get("MOMO_SUBSCRIPTION_KEY", "")
MOMO_API_USER = os.environ.get("MOMO_API_USER", "")
MOMO_API_KEY = os.environ.get("MOMO_API_KEY", "")
MOMO_CURRENCY = os.environ.get("MOMO_CURRENCY", "")

# Browser clients on other origins (the Vite frontend) may call only the API. Origins are an
# explicit allow-list from the environment; JWTs travel in the Authorization header, so no
# credentialed (cookie) CORS is enabled.
CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get("DJANGO_CORS_ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]
# Public URL of the web frontend, used in emails (password reset links).
FRONTEND_URL = os.environ.get("RMS_FRONTEND_URL", "http://localhost:5173")

# Outgoing email: SMTP when EMAIL_HOST is set (see config/settings/email.py and .env.example).
globals().update(email_settings(os.environ, fallback_backend=SMTP_BACKEND))

CORS_URLS_REGEX = r"^/api/.*$"
CORS_ALLOW_CREDENTIALS = False
# Lets the frontend on another origin read the file name of a CSV download.
CORS_EXPOSE_HEADERS = ["Content-Disposition"]

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(
        minutes=read_environment_integer(
            os.environ, "JWT_ACCESS_TOKEN_LIFETIME_MINUTES", 15, minimum=1
        )
    ),
    "REFRESH_TOKEN_LIFETIME": timedelta(
        days=read_environment_integer(os.environ, "JWT_REFRESH_TOKEN_LIFETIME_DAYS", 1, minimum=1)
    ),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    # Record each sign-in on the user, shown under Security → Sessions.
    "UPDATE_LAST_LOGIN": True,
}
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "verbose"}},
    "formatters": {"verbose": {"()": "infrastructure.logging.formatters.JSONFormatter"}},
    "root": {"handlers": ["console"], "level": os.environ.get("DJANGO_LOG_LEVEL", "INFO")},
}
