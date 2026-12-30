import { Schema } from "effect"

export class LoginCodeInvalidError extends Schema.TaggedError<LoginCodeInvalidError>()(
  "LoginCodeInvalidError",
  {},
) {}

/** The attempt is over: used, too old, out of tries, or started in another browser. */
export class LoginAttemptExpiredError extends Schema.TaggedError<LoginAttemptExpiredError>()(
  "LoginAttemptExpiredError",
  {},
) {}

export class LoginAttemptLimitExceededError extends Schema.TaggedError<LoginAttemptLimitExceededError>()(
  "LoginAttemptLimitExceededError",
  { limit: Schema.Int },
) {}
