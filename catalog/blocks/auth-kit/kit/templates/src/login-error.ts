import { Schema } from "effect"

// A 401 means "log in, then ask again", so nothing within a login answers with one.

export class LoginExpiredError extends Schema.TaggedError<
  LoginExpiredError,
  { readonly brand: unique symbol }
>()("LoginExpiredError", {}, { httpApiStatus: 410 }) {}

export class TooManyTriesError extends Schema.TaggedError<
  TooManyTriesError,
  { readonly brand: unique symbol }
>()("TooManyTriesError", { retryAfter: Schema.Duration }, { httpApiStatus: 429 }) {}

/** Only a client sees this one: the server could not be reached, or it answered what the login does not declare. */
export class LoginUnavailableError extends Schema.TaggedError<
  LoginUnavailableError,
  { readonly brand: unique symbol }
>()("LoginUnavailableError", { cause: Schema.Defect() }) {}

export class NotLoggedInError extends Schema.TaggedError<
  NotLoggedInError,
  { readonly brand: unique symbol }
>()("NotLoggedInError", {}, { httpApiStatus: 401 }) {}
