import { Schema } from "effect"

export class LoginCodeInvalidError extends Schema.TaggedError<
  LoginCodeInvalidError,
  { readonly brand: unique symbol }
>()("LoginCodeInvalidError", {}) {}

export class LoginAttemptExpiredError extends Schema.TaggedError<
  LoginAttemptExpiredError,
  { readonly brand: unique symbol }
>()("LoginAttemptExpiredError", {}) {}

export class LoginAttemptLimitExceededError extends Schema.TaggedError<
  LoginAttemptLimitExceededError,
  { readonly brand: unique symbol }
>()("LoginAttemptLimitExceededError", { limit: Schema.Int }) {}
