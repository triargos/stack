import { Api } from "@repo/contract/api"
import {
  LoginAttemptExpiredHttpError,
  LoginAttemptLimitExceededHttpError,
  LoginCodeInvalidHttpError,
} from "@repo/contract/login-http-errors"
import {
  TwoFactorCodeInvalidHttpError,
  TwoFactorCodeRequiredHttpError,
  TwoFactorTryLimitExceededHttpError,
} from "@repo/contract/two-factor-http-errors"
import { LOGIN_ATTEMPT_DURATION, LoginAttemptId } from "@repo/domain/login-attempt"
import { LoginAttemptExpiredError } from "@repo/domain/login-error"
import { LoginService, LoginServiceLayer } from "@repo/modules/login-service"
import { Effect, Layer, Option, Schema } from "effect"
import { HttpServerRequest } from "effect/http"
import { HttpApiBuilder, HttpApiSecurity } from "effect/http-api"

/** Ties a login attempt to the browser that started it, so an emailed code is of no use anywhere else. */
const LoginCookie = HttpApiSecurity.apiKey({ key: "login", in: "cookie" })

const setLoginCookie = (loginAttemptId: LoginAttemptId) =>
  HttpApiBuilder.securitySetCookie(LoginCookie, loginAttemptId, {
    path: "/api/login",
    sameSite: "lax",
    maxAge: LOGIN_ATTEMPT_DURATION,
  })

const readLoginCookie = HttpServerRequest.schemaCookies(Schema.Struct({ login: LoginAttemptId })).pipe(
  Effect.map(({ login }) => login),
  Effect.catchTag("SchemaError", () => LoginAttemptExpiredError.make({})),
)

const refuseLimitExceeded = () => Effect.fail(LoginAttemptLimitExceededHttpError.make({}))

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

    return handlers.handleAll({
      startLogin: Effect.fn("LoginController.startLogin")(
        function* ({ payload }) {
          const loginAttemptId = yield* loginService.startLogin(payload.email)
          yield* setLoginCookie(loginAttemptId)
        },
        Effect.catchTags({ LoginAttemptLimitExceededError: refuseLimitExceeded }),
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

export const LoginControllerLayer = LoginControllerLayerNoDeps.pipe(Layer.provide(LoginServiceLayer))
