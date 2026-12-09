from .base import *  # noqa: F403

DEBUG = True
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]
CORS_ALLOWED_ORIGINS = CORS_ALLOWED_ORIGINS or [  # noqa: F405
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
