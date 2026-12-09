from common.exceptions import DomainError
from rest_framework.exceptions import APIException


class RestaurantError(DomainError):
    pass


class RestaurantHasProtectedHistory(APIException):
    """Hard deletion would destroy records that must be retained (payments, ledgers, audit)."""

    status_code = 409
    default_detail = (
        "This restaurant has financial, reservation, inventory, or audit history and cannot be "
        "deleted. Deactivate it instead by setting is_active to false."
    )
    default_code = "restaurant_has_protected_history"


class RegistrationsClosed(APIException):
    status_code = 403
    default_detail = (
        "RMS is not accepting new restaurants right now. Please try again later or contact us."
    )
    default_code = "registrations_closed"
