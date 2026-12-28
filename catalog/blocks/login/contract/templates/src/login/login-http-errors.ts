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

/** Said openly: it tells which domains are allowed, not who has an account. */
export class EmailDomainNotAllowedHttpError extends Schema.TaggedError<
  EmailDomainNotAllowedHttpError,
  { readonly brand: unique symbol }
>()(
  "EmailDomainNotAllowedHttpError",
  { message: message("Addresses of this domain can't log in here.") },
  { httpApiStatus: 403 },
) {}

/** Only who reads the address's mail gets to see this. */
export class RegistrationClosedHttpError extends Schema.TaggedError<
  RegistrationClosedHttpError,
  { readonly brand: unique symbol }
>()(
  "RegistrationClosedHttpError",
  { message: message("There is no account for this address, and registration is closed.") },
  { httpApiStatus: 403 },
) {}

/** Too many from one network, whatever the addresses. */
export class LoginRateLimitExceededHttpError extends Schema.TaggedError<
  LoginRateLimitExceededHttpError,
  { readonly brand: unique symbol }
>()(
  "LoginRateLimitExceededHttpError",
  { message: message("Too many logins from your network. Try again in 15 minutes.") },
  { httpApiStatus: 429 },
) {}

export class LoginEmailNotSentHttpError extends Schema.TaggedError<
  LoginEmailNotSentHttpError,
  { readonly brand: unique symbol }
>()(
  "LoginEmailNotSentHttpError",
  { message: message("The email could not be sent. Try again in a moment.") },
  { httpApiStatus: 503 },
) {}
