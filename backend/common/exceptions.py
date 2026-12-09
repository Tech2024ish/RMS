import logging

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.exceptions import ValidationError
from rest_framework.fields import get_error_detail
from rest_framework.response import Response
from rest_framework.views import exception_handler

logger = logging.getLogger(__name__)


class DomainError(Exception):
    """Base exception for errors that remain within a domain boundary."""


def api_exception_handler(exc: Exception, context: dict[str, object]) -> Response | None:
    if isinstance(exc, DjangoValidationError):
        # Model save()/delete() guards (immutable ledgers, unit locks, tenant checks) raise
        # Django's ValidationError. These are expected rule violations, so they get DRF's
        # standard 400 shape; every other unexpected exception still falls through to 500.
        logger.warning("Model validation rejected API request: %s", "; ".join(exc.messages))
        exc = ValidationError(detail=get_error_detail(exc))
    response = exception_handler(exc, context)
    if response is not None:
        return response
    if isinstance(exc, DomainError):
        return Response({"detail": str(exc)}, status=400)
    logger.exception("Unhandled API exception")
    return Response({"detail": "An unexpected server error occurred."}, status=500)
