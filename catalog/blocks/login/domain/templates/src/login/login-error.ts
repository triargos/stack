import { Schema } from "effect"

export class LoginCodeInvalidError extends Schema.TaggedError<
  LoginCodeInvalidError,
  { readonly brand: unique symbol }
>()("LoginCodeInvalidError", {}) {}

/** The attempt is over: used, too old, out of tries, or started in another browser. */
export class LoginAttemptExpiredError extends Schema.TaggedError<
  LoginAttemptExpiredError,
  { readonly brand: unique symbol }
>()("LoginAttemptExpiredError", {}) {}

export class LoginAttemptLimitExceededError extends Schema.TaggedError<
  LoginAttemptLimitExceededError,
  { readonly brand: unique symbol }
>()("LoginAttemptLimitExceededError", { limit: Schema.Int }) {}
