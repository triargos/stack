import { Effect, Schema } from "effect"

const message = (text: string) => Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(text)))

// A 401 means "log in, then ask again", so nothing within a login answers with one.

export class LoginExpiredError extends Schema.TaggedError<LoginExpiredError>()(
  "LoginExpiredError",
  { message: message("This login has expired and cannot be used to proceed. Please start again.") },
  { httpApiStatus: 410 },
) {}

export class OAuthLoginFailedError extends Schema.TaggedError<OAuthLoginFailedError>()(
  "OAuthLoginFailedError",
  { message: message("This login was not confirmed and cannot be used to proceed. Please start again.") },
  { httpApiStatus: 422 },
) {}

export class EmailNotVerifiedError extends Schema.TaggedError<EmailNotVerifiedError>()(
  "EmailNotVerifiedError",
  {
    message: message(
      "This account has no verified email address and cannot be used to log in. Please verify it there first.",
    ),
  },
  { httpApiStatus: 403 },
) {}

export class RateLimitExceededError extends Schema.TaggedError<RateLimitExceededError>()(
  "RateLimitExceededError",
  { message: Schema.String, retryAfter: Schema.Duration },
  { httpApiStatus: 429 },
) {}

export class NotLoggedInError extends Schema.TaggedError<NotLoggedInError>()(
  "NotLoggedInError",
  { message: message("You are not logged in and cannot continue. Please log in first.") },
  { httpApiStatus: 401 },
) {}
