import * as AuthMethod from "@repo/auth-kit/auth-method"
import { EmailAddress } from "@repo/auth-kit/login"
import { Schema, String } from "effect"
import { DomainNotAllowedHttpError } from "./login-policies.ts"
import { errorMessage } from "../error-message.ts"

export const LoginCode = Schema.String.check(Schema.isPattern(/^\d{8}$/)).pipe(Schema.brand("LoginCode"))

export type LoginCode = typeof LoginCode.Type

const otherSite = "https://other.invalid"

/** A path of this site, such as `/notes?page=2`. `//evil.example` and `/\evil.example` lead to another site, so they are none. */
export const PagePath = Schema.String.check(
  Schema.makeFilter((path) => String.startsWith("/")(path) && new URL(path, otherSite).origin === otherSite, {
    expected: "a path of this site, such as /notes",
  }),
).pipe(Schema.brand("PagePath"))

export type PagePath = typeof PagePath.Type

export class LoginEmailNotSentHttpError extends Schema.TaggedError<LoginEmailNotSentHttpError>()(
  "LoginEmailNotSentHttpError",
  { message: errorMessage("The email with your code could not be sent. Please try again in a moment.") },
  { httpApiStatus: 503 },
) {}

export class LoginCodeInvalidHttpError extends Schema.TaggedError<LoginCodeInvalidHttpError>()(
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
    payload: Schema.Struct({ email: EmailAddress, redirectTo: Schema.optional(PagePath) }),
    error: [DomainNotAllowedHttpError, LoginEmailNotSentHttpError],
  },
  confirm: { payload: Schema.Struct({ code: LoginCode }), error: [LoginCodeInvalidHttpError] },
})
