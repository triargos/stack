import * as AuthMethod from "@repo/auth-kit/auth-method"
import { EmailAddress } from "@repo/auth-kit/login"
import { Schema } from "effect"
import { DomainNotAllowedHttpError } from "./login-policies.ts"
import { errorMessage } from "../error-message.ts"

export const LoginCode = Schema.String.check(Schema.isPattern(/^\d{8}$/)).pipe(Schema.brand("LoginCode"))

export type LoginCode = typeof LoginCode.Type

export class LoginEmailNotSentHttpError extends Schema.TaggedError<
  LoginEmailNotSentHttpError,
  { readonly brand: unique symbol }
>()(
  "LoginEmailNotSentHttpError",
  { message: errorMessage("The email with your code could not be sent. Please try again in a moment.") },
  { httpApiStatus: 503 },
) {}

export class LoginCodeInvalidHttpError extends Schema.TaggedError<
  LoginCodeInvalidHttpError,
  { readonly brand: unique symbol }
>()(
  "LoginCodeInvalidHttpError",
  {
    message: errorMessage(
      "This code is wrong and cannot be used to log in. Please enter the code from the latest email.",
    ),
  },
  { httpApiStatus: 422 },
) {}

export const EmailLogin = AuthMethod.make("Email", {
  start: {
    payload: Schema.Struct({ email: EmailAddress }),
    error: [DomainNotAllowedHttpError, LoginEmailNotSentHttpError],
  },
  confirm: { payload: Schema.Struct({ code: LoginCode }), error: [LoginCodeInvalidHttpError] },
})
