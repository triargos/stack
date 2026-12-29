import { Effect, Schema } from "effect"

const message = (text: string) => Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(text)))

// A 401 means "log in, then ask again", so nothing within a login answers with one.

export class LoginExpiredError extends Schema.TaggedError<
  LoginExpiredError,
  { readonly brand: unique symbol }
>()("LoginExpiredError", { message: message("This login is over. Start again.") }, { httpApiStatus: 410 }) {}

export class TooManyTriesError extends Schema.TaggedError<
  TooManyTriesError,
  { readonly brand: unique symbol }
>()(
  "TooManyTriesError",
  { message: message("Too many tries. Try again later."), retryAfter: Schema.Duration },
  { httpApiStatus: 429 },
) {}

/** Only a client sees this one: the server could not be reached, or it answered what the login does not declare. */
export class LoginUnavailableError extends Schema.TaggedError<
  LoginUnavailableError,
  { readonly brand: unique symbol }
>()("LoginUnavailableError", {
  message: message("The login did not answer. Try again in a moment."),
  cause: Schema.Defect(),
}) {}

export class NotLoggedInError extends Schema.TaggedError<
  NotLoggedInError,
  { readonly brand: unique symbol }
>()("NotLoggedInError", { message: message("Log in to continue.") }, { httpApiStatus: 401 }) {}
