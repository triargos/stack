import { Effect, Schema } from "effect"

const message = (text: string) => Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(text)))

export class LoginAttemptLimitExceededHttpError extends Schema.TaggedError<
  LoginAttemptLimitExceededHttpError,
  { readonly brand: unique symbol }
>()(
  "LoginAttemptLimitExceededHttpError",
  {
    message: message("Too many login emails to this address. Use the last one, or try again in 15 minutes."),
  },
  { httpApiStatus: 429 },
) {}

export class LoginCodeInvalidHttpError extends Schema.TaggedError<
  LoginCodeInvalidHttpError,
  { readonly brand: unique symbol }
>()("LoginCodeInvalidHttpError", { message: message("This code is wrong.") }, { httpApiStatus: 422 }) {}

export class LoginAttemptExpiredHttpError extends Schema.TaggedError<
  LoginAttemptExpiredHttpError,
  { readonly brand: unique symbol }
>()(
  "LoginAttemptExpiredHttpError",
  { message: message("This code no longer works here. Ask for a new one.") },
  { httpApiStatus: 410 },
) {}
