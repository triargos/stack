import { Duration, Result, Schema } from "effect"
import { EmailAddress } from "../user/email-address.ts"
import { LoginCodeInvalidError } from "./login-error.ts"

export const LOGIN_ATTEMPT_DURATION = Duration.minutes(15)

/** How often one attempt may be confirmed, wrong codes included. */
export const LOGIN_ATTEMPT_TRIES = 5

/** How many attempts one address may have open, so that nobody floods its mailbox or guesses on. */
export const OPEN_LOGIN_ATTEMPT_LIMIT = 5

/** Known only to the browser that started the attempt: a code works nowhere else. */
export const LoginAttemptId = Schema.String.check(Schema.isUUID(4)).pipe(Schema.brand("LoginAttemptId"))

export type LoginAttemptId = typeof LoginAttemptId.Type

export const LoginCode = Schema.String.check(
  Schema.isPattern(/^\d{8}$/, { message: "Enter the 8 digits from the email." }),
).pipe(Schema.brand("LoginCode"))

export type LoginCode = typeof LoginCode.Type

/** Someone wants to log in with an address. Its code, emailed there, shows that they read its mail. */
export const LoginAttempt = Schema.Struct({
  loginAttemptId: LoginAttemptId,
  email: Schema.toType(EmailAddress),
  code: LoginCode,
  expiresAt: Schema.DateTimeUtc,
})

export type LoginAttempt = typeof LoginAttempt.Type

export const requireLoginCode = ({
  attempt,
  code,
}: {
  readonly attempt: LoginAttempt
  readonly code: LoginCode
}) => (attempt.code === code ? Result.void : Result.fail(LoginCodeInvalidError.make({})))
