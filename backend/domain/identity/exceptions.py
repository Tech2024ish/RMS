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


class GoogleSignInRefused(IdentityError):
    """The Google account cannot be used to sign in to RMS."""


class OneTimeCodeRequired(IdentityError):
    """The account has two-step verification and no code was given."""


class InvalidEmailCodeError(IdentityError):
    """The emailed code is wrong, expired, used or locked after too many tries."""
