import * as AuthMethod from "@repo/auth-kit/auth-method"
import { EmailAddress } from "@repo/auth-kit/login"
import { Schema } from "effect"
import { DomainNotAllowedError } from "./login-policies.ts"
import { errorMessage } from "../error-message.ts"

export const LoginCode = Schema.String.check(
  Schema.isPattern(/^\d{8}$/, { message: "Enter the 8 digits from the email." }),
).pipe(Schema.brand("LoginCode"))

export type LoginCode = typeof LoginCode.Type

export class LoginEmailNotSentError extends Schema.TaggedError<
  LoginEmailNotSentError,
  { readonly brand: unique symbol }
>()(
  "LoginEmailNotSentError",
  { message: errorMessage("The email could not be sent. Try again in a moment.") },
  { httpApiStatus: 503 },
) {}

export class LoginCodeInvalidError extends Schema.TaggedError<
  LoginCodeInvalidError,
  { readonly brand: unique symbol }
>()("LoginCodeInvalidError", { message: errorMessage("This code is wrong.") }, { httpApiStatus: 422 }) {}

export const EmailLogin = AuthMethod.make("Email", {
  start: {
    payload: Schema.Struct({ email: EmailAddress }),
    error: [DomainNotAllowedError, LoginEmailNotSentError],
  },
  confirm: { payload: Schema.Struct({ code: LoginCode }), error: [LoginCodeInvalidError] },
})
