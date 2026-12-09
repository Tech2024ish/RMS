import os

from .base import *  # noqa: F403
from .email import CONSOLE_BACKEND, email_settings

DEBUG = True
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]
CORS_ALLOWED_ORIGINS = CORS_ALLOWED_ORIGINS or [  # noqa: F405
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
# Real email when EMAIL_HOST is set in .env; otherwise emails (password reset and
# verification links, alerts) are printed to the server log: `docker compose logs web`.
globals().update(email_settings(os.environ, fallback_backend=CONSOLE_BACKEND))
