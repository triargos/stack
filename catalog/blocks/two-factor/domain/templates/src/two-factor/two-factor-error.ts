import { Schema } from "effect"

export class AuthenticatorAlreadyEnabledError extends Schema.TaggedError<AuthenticatorAlreadyEnabledError>()(
  "AuthenticatorAlreadyEnabledError",
  {},
) {}

export class AuthenticatorSetupExpiredError extends Schema.TaggedError<AuthenticatorSetupExpiredError>()(
  "AuthenticatorSetupExpiredError",
  {},
) {}

export class TwoFactorCodeInvalidError extends Schema.TaggedError<TwoFactorCodeInvalidError>()(
  "TwoFactorCodeInvalidError",
  {},
) {}
