import { Effect, Schema } from "effect"

const message = (text: string) => Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(text)))

export class TwoFactorCodeRequiredHttpError extends Schema.TaggedError<
  TwoFactorCodeRequiredHttpError,
  { readonly brand: unique symbol }
>()(
  "TwoFactorCodeRequiredHttpError",
  { message: message("Enter the code from your authenticator app.") },
  { httpApiStatus: 422 },
) {}

export class TwoFactorCodeInvalidHttpError extends Schema.TaggedError<
  TwoFactorCodeInvalidHttpError,
  { readonly brand: unique symbol }
>()(
  "TwoFactorCodeInvalidHttpError",
  { message: message("This code is wrong or was used before.") },
  { httpApiStatus: 422 },
) {}

export class TwoFactorTryLimitExceededHttpError extends Schema.TaggedError<
  TwoFactorTryLimitExceededHttpError,
  { readonly brand: unique symbol }
>()(
  "TwoFactorTryLimitExceededHttpError",
  { message: message("Too many wrong codes. Try again in 15 minutes.") },
  { httpApiStatus: 429 },
) {}

export class TwoFactorAlreadyEnabledHttpError extends Schema.TaggedError<
  TwoFactorAlreadyEnabledHttpError,
  { readonly brand: unique symbol }
>()(
  "TwoFactorAlreadyEnabledHttpError",
  { message: message("Two-factor authentication is on already.") },
  { httpApiStatus: 409 },
) {}

export class TwoFactorSetupNotStartedHttpError extends Schema.TaggedError<
  TwoFactorSetupNotStartedHttpError,
  { readonly brand: unique symbol }
>()(
  "TwoFactorSetupNotStartedHttpError",
  { message: message("This setup is over. Start again.") },
  { httpApiStatus: 409 },
) {}
