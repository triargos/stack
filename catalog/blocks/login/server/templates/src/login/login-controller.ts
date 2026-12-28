import { Api } from "@repo/contract/api"
import {
  EmailDomainNotAllowedHttpError,
  LoginAttemptExpiredHttpError,
  LoginAttemptLimitExceededHttpError,
  LoginCodeInvalidHttpError,
  LoginEmailNotSentHttpError,
  LoginRateLimitExceededHttpError,
  RegistrationClosedHttpError,
} from "@repo/contract/login-http-errors"
import {
  TwoFactorCodeInvalidHttpError,
  TwoFactorCodeRequiredHttpError,
  TwoFactorTryLimitExceededHttpError,
} from "@repo/contract/two-factor-http-errors"
import { LOGIN_ATTEMPT_DURATION, LoginAttemptId } from "@repo/domain/login-attempt"
import { LoginAttemptExpiredError } from "@repo/domain/login-error"
import type { EmailNotSentError } from "@repo/modules/email-sender"
import { LoginService, LoginServiceLayer } from "@repo/modules/login-service"
import { Effect, Layer, Option, Schema } from "effect"
import { HttpServerRequest } from "effect/http"
import { HttpApiBuilder, HttpApiSecurity } from "effect/http-api"
import { Email } from "../email.ts"
import { LoginRateLimit, LoginRateLimitLayer } from "./login-rate-limit.ts"

/** Ties a login attempt to the browser that started it, so an emailed code is of no use anywhere else. */
const LoginCookie = HttpApiSecurity.apiKey({ key: "__Host-login", in: "cookie" })

const setLoginCookie = (loginAttemptId: LoginAttemptId) =>
  HttpApiBuilder.securitySetCookie(LoginCookie, loginAttemptId, {
    path: "/",
    sameSite: "lax",
    maxAge: LOGIN_ATTEMPT_DURATION,
  })

const readLoginCookie = HttpServerRequest.schemaCookies(
  Schema.Struct({ "__Host-login": LoginAttemptId }),
).pipe(
  Effect.map((cookies) => cookies["__Host-login"]),
  Effect.catchTag("SchemaError", () => LoginAttemptExpiredError.make({})),
)

const refuseRateLimitExceeded = () => Effect.fail(LoginRateLimitExceededHttpError.make({}))

const refuseLimitExceeded = () => Effect.fail(LoginAttemptLimitExceededHttpError.make({}))

const refuseEmailDomain = () => Effect.fail(EmailDomainNotAllowedHttpError.make({}))

const refuseRegistration = () => Effect.fail(RegistrationClosedHttpError.make({}))

const refuseEmailNotSent = (error: EmailNotSentError) =>
  Effect.logError("A login email was not sent", error).pipe(
    Effect.andThen(LoginEmailNotSentHttpError.make({})),
  )

const refuseCodeInvalid = () => Effect.fail(LoginCodeInvalidHttpError.make({}))

const refuseAttemptExpired = () => Effect.fail(LoginAttemptExpiredHttpError.make({}))

const refuseTwoFactorCodeRequired = () => Effect.fail(TwoFactorCodeRequiredHttpError.make({}))

const refuseTwoFactorCodeInvalid = () => Effect.fail(TwoFactorCodeInvalidHttpError.make({}))

const refuseTwoFactorTryLimitExceeded = () => Effect.fail(TwoFactorTryLimitExceededHttpError.make({}))

export const LoginControllerLayerNoDeps = HttpApiBuilder.group(
  Api,
  "login",
  Effect.fn(function* (handlers) {
    const loginService = yield* LoginService
    const loginRateLimit = yield* LoginRateLimit

    return handlers.handleAll({
      startLogin: Effect.fn("LoginController.startLogin")(
        function* ({ payload }) {
          yield* loginRateLimit.requireLoginRate
          const loginAttemptId = yield* loginService.startLogin(payload.email)
          yield* setLoginCookie(loginAttemptId)
        },
        Effect.catchTags({
          LoginRateLimitExceededError: refuseRateLimitExceeded,
          LoginAttemptLimitExceededError: refuseLimitExceeded,
          EmailDomainNotAllowedError: refuseEmailDomain,
          EmailNotSentError: refuseEmailNotSent,
        }),
      ),
      confirmLogin: Effect.fn("LoginController.confirmLogin")(
        function* ({ payload }) {
          const loginAttemptId = yield* readLoginCookie

          yield* loginService.confirmLogin({
            loginAttemptId,
            code: payload.code,
            twoFactorCode: Option.fromUndefinedOr(payload.twoFactorCode),
          })
        },
        Effect.catchTags({
          EmailDomainNotAllowedError: refuseEmailDomain,
          RegistrationClosedError: refuseRegistration,
          LoginCodeInvalidError: refuseCodeInvalid,
          LoginAttemptExpiredError: refuseAttemptExpired,
          TwoFactorCodeRequiredError: refuseTwoFactorCodeRequired,
          TwoFactorCodeInvalidError: refuseTwoFactorCodeInvalid,
          TwoFactorTryLimitExceededError: refuseTwoFactorTryLimitExceeded,
        }),
      ),
    })
  }),
)

export const LoginControllerLayer = LoginControllerLayerNoDeps.pipe(
  Layer.provide([LoginServiceLayer, LoginRateLimitLayer]),
  Layer.provide(Email),
)
