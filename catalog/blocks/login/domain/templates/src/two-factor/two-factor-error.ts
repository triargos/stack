import { Schema } from "effect"

export class TwoFactorAlreadyEnabledError extends Schema.TaggedError<TwoFactorAlreadyEnabledError>()(
  "TwoFactorAlreadyEnabledError",
  {},
) {}

export class TwoFactorSetupNotStartedError extends Schema.TaggedError<TwoFactorSetupNotStartedError>()(
  "TwoFactorSetupNotStartedError",
  {},
) {}

/** The person has turned two-factor authentication on and gave no code. */
export class TwoFactorCodeRequiredError extends Schema.TaggedError<TwoFactorCodeRequiredError>()(
  "TwoFactorCodeRequiredError",
  {},
) {}

/** Wrong, too old, or used before. */
export class TwoFactorCodeInvalidError extends Schema.TaggedError<TwoFactorCodeInvalidError>()(
  "TwoFactorCodeInvalidError",
  {},
) {}

export class TwoFactorTryLimitExceededError extends Schema.TaggedError<TwoFactorTryLimitExceededError>()(
  "TwoFactorTryLimitExceededError",
  { limit: Schema.Int },
) {}
