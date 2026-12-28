import { Schema } from "effect"

export class TwoFactorAlreadyEnabledError extends Schema.TaggedError<
  TwoFactorAlreadyEnabledError,
  { readonly brand: unique symbol }
>()("TwoFactorAlreadyEnabledError", {}) {}

export class TwoFactorSetupNotStartedError extends Schema.TaggedError<
  TwoFactorSetupNotStartedError,
  { readonly brand: unique symbol }
>()("TwoFactorSetupNotStartedError", {}) {}

export class TwoFactorCodeRequiredError extends Schema.TaggedError<
  TwoFactorCodeRequiredError,
  { readonly brand: unique symbol }
>()("TwoFactorCodeRequiredError", {}) {}

export class TwoFactorCodeInvalidError extends Schema.TaggedError<
  TwoFactorCodeInvalidError,
  { readonly brand: unique symbol }
>()("TwoFactorCodeInvalidError", {}) {}

export class TwoFactorTryLimitExceededError extends Schema.TaggedError<
  TwoFactorTryLimitExceededError,
  { readonly brand: unique symbol }
>()("TwoFactorTryLimitExceededError", { limit: Schema.Int }) {}
