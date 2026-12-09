from rest_framework.exceptions import APIException


class NoTableAvailable(APIException):
    status_code = 409
    default_detail = "No table is free for that party size and time. Please choose another time."
    default_code = "no_table_available"
