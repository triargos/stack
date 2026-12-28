import { EmailAddress } from "@repo/domain/email-address"
import { LoginCode } from "@repo/domain/login-attempt"
import { TwoFactorCode } from "@repo/domain/two-factor"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api"
import {
  TwoFactorCodeInvalidHttpError,
  TwoFactorCodeRequiredHttpError,
  TwoFactorTryLimitExceededHttpError,
} from "../two-factor/two-factor-http-errors.ts"
import {
  EmailDomainNotAllowedHttpError,
  LoginAttemptExpiredHttpError,
  LoginAttemptLimitExceededHttpError,
  LoginCodeInvalidHttpError,
  LoginEmailNotSentHttpError,
  LoginRateLimitExceededHttpError,
  RegistrationClosedHttpError,
} from "./login-http-errors.ts"

export class LoginApi extends HttpApiGroup.make("login").add(
  /** Emails a code. The answer's cookie ties it to this browser. */
  HttpApiEndpoint.post("startLogin", "/login", {
    payload: Schema.Struct({ email: EmailAddress }),
    success: HttpApiSchema.NoContent,
    error: [
      LoginRateLimitExceededHttpError,
      LoginAttemptLimitExceededHttpError,
      EmailDomainNotAllowedHttpError,
      LoginEmailNotSentHttpError,
    ],
  }),
  /** Opens a session. After `TwoFactorCodeRequiredHttpError`, send the same code again with a `twoFactorCode`. */
  HttpApiEndpoint.post("confirmLogin", "/login/confirm", {
    payload: Schema.Struct({ code: LoginCode, twoFactorCode: Schema.optionalKey(TwoFactorCode) }),
    success: HttpApiSchema.NoContent,
    error: [
      EmailDomainNotAllowedHttpError,
      RegistrationClosedHttpError,
      LoginCodeInvalidHttpError,
      LoginAttemptExpiredHttpError,
      TwoFactorCodeRequiredHttpError,
      TwoFactorCodeInvalidHttpError,
      TwoFactorTryLimitExceededHttpError,
    ],
  }),
) {}
