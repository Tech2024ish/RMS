from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError
from django.test import RequestFactory, SimpleTestCase

from common.exceptions import api_exception_handler


def _handle(error):
    try:
        raise error
    except Exception as raised:
        return api_exception_handler(raised, {"request": RequestFactory().get("/")})


class ModelValidationTranslationTests(SimpleTestCase):
    def test_model_validation_message_becomes_http_400(self):
        response = _handle(DjangoValidationError("Payment records are immutable."))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data, ["Payment records are immutable."])

    def test_model_field_validation_keeps_field_keys(self):
        response = _handle(
            DjangoValidationError({"restaurant": "Payment and order must share a restaurant."})
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.data, {"restaurant": ["Payment and order must share a restaurant."]}
        )

    def test_programming_errors_are_not_hidden_as_validation_failures(self):
        for error in (TypeError("bad call"), IntegrityError("constraint"), KeyError("missing")):
            with self.subTest(error=type(error).__name__):
                with self.assertLogs("common.exceptions", level="ERROR"):
                    response = _handle(error)
                self.assertEqual(response.status_code, 500)
                self.assertEqual(response.data, {"detail": "An unexpected server error occurred."})
