import { Schema } from "effect"

export class AuthenticatorAlreadyEnabledError extends Schema.TaggedError<
  AuthenticatorAlreadyEnabledError,
  { readonly brand: unique symbol }
>()("AuthenticatorAlreadyEnabledError", {}) {}

export class AuthenticatorSetupExpiredError extends Schema.TaggedError<
  AuthenticatorSetupExpiredError,
  { readonly brand: unique symbol }
>()("AuthenticatorSetupExpiredError", {}) {}

export class TwoFactorCodeInvalidError extends Schema.TaggedError<
  TwoFactorCodeInvalidError,
  { readonly brand: unique symbol }
>()("TwoFactorCodeInvalidError", {}) {}
