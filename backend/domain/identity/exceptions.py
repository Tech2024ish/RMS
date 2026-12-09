from common.exceptions import DomainError


class IdentityError(DomainError):
    pass


class InvalidCredentialsError(IdentityError):
    pass


class InvalidResetTokenError(IdentityError):
    pass


class InvalidVerificationTokenError(IdentityError):
    pass


class AlreadyVerifiedError(IdentityError):
    pass


class InvalidOneTimeCodeError(IdentityError):
    pass


class TwoFactorStateError(IdentityError):
    pass
