import { Effect, Schema } from "effect"

const message = (text: string) => Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(text)))

// A 401 means "log in, then ask again", so nothing within a login answers with one.

export class LoginExpiredError extends Schema.TaggedError<
  LoginExpiredError,
  { readonly brand: unique symbol }
>()("LoginExpiredError", { message: message("This login is over. Start again.") }, { httpApiStatus: 410 }) {}

export class RateLimitExceededError extends Schema.TaggedError<
  RateLimitExceededError,
  { readonly brand: unique symbol }
>()(
  "RateLimitExceededError",
  { message: message("Too many requests. Try again later."), retryAfter: Schema.Duration },
  { httpApiStatus: 429 },
) {}

export class NotLoggedInError extends Schema.TaggedError<
  NotLoggedInError,
  { readonly brand: unique symbol }
>()("NotLoggedInError", { message: message("Log in to continue.") }, { httpApiStatus: 401 }) {}
