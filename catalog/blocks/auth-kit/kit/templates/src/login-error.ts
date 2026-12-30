import { Effect, Schema } from "effect"

const message = (text: string) => Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(text)))

// A 401 means "log in, then ask again", so nothing within a login answers with one.

export class LoginExpiredError extends Schema.TaggedError<
  LoginExpiredError,
  { readonly brand: unique symbol }
>()(
  "LoginExpiredError",
  { message: message("This login has expired and cannot be used to proceed. Please start again.") },
  { httpApiStatus: 410 },
) {}

export class RateLimitExceededError extends Schema.TaggedError<
  RateLimitExceededError,
  { readonly brand: unique symbol }
>()(
  "RateLimitExceededError",
  { message: Schema.String, retryAfter: Schema.Duration },
  { httpApiStatus: 429 },
) {}

export class NotLoggedInError extends Schema.TaggedError<
  NotLoggedInError,
  { readonly brand: unique symbol }
>()(
  "NotLoggedInError",
  { message: message("You are not logged in and cannot continue. Please log in first.") },
  { httpApiStatus: 401 },
) {}
