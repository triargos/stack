import { Schema } from "effect"

export class AuthenticatorAlreadyEnabledError extends Schema.TaggedError<
  AuthenticatorAlreadyEnabledError,
  { readonly brand: unique symbol }
>()("AuthenticatorAlreadyEnabledError", {}) {}

export class AuthenticatorSetupOverError extends Schema.TaggedError<
  AuthenticatorSetupOverError,
  { readonly brand: unique symbol }
>()("AuthenticatorSetupOverError", {}) {}

/** The code is wrong, or was used before. */
export class TwoFactorCodeInvalidError extends Schema.TaggedError<
  TwoFactorCodeInvalidError,
  { readonly brand: unique symbol }
>()("TwoFactorCodeInvalidError", {}) {}
