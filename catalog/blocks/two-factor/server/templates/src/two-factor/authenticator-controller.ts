import { Api } from "@repo/contract/api"
import {
  AuthenticatorAlreadyEnabledHttpError,
  AuthenticatorSetupExpiredHttpError,
} from "@repo/contract/authenticator-api"
import { CurrentUser } from "@repo/contract/identity"
import { TwoFactorCodeInvalidHttpError } from "@repo/contract/two-factor-login"
import { AuthenticatorService, AuthenticatorServiceLayer } from "@repo/modules/authenticator-service"
import { RecentLoginPolicyLayer } from "@repo/modules/login-policy-layers"
import { Effect, Layer } from "effect"
import { HttpApiBuilder } from "effect/http-api"

const refuseAlreadyEnabled = () => Effect.fail(AuthenticatorAlreadyEnabledHttpError.make({}))

const refuseCodeInvalid = () => Effect.fail(TwoFactorCodeInvalidHttpError.make({}))

const refuseSetupExpired = () => Effect.fail(AuthenticatorSetupExpiredHttpError.make({}))

export const AuthenticatorControllerLayerNoDeps = HttpApiBuilder.group(
  Api,
  "authenticator",
  Effect.fn(function* (handlers) {
    const authenticators = yield* AuthenticatorService

    return handlers.handleAll({
      getAuthenticator: Effect.fnUntraced(function* () {
        const { id } = yield* CurrentUser

        return { enabled: yield* authenticators.isEnabled(id) }
      }),
      setUpAuthenticator: () =>
        authenticators.setUp.pipe(
          Effect.map((uri) => ({ uri })),
          Effect.catchTag("AuthenticatorAlreadyEnabledError", refuseAlreadyEnabled),
        ),
      enableAuthenticator: ({ payload }) =>
        authenticators.enable(payload.code).pipe(
          Effect.map((recoveryCodes) => ({ recoveryCodes })),
          Effect.catchTags({
            TwoFactorCodeInvalidError: refuseCodeInvalid,
            AuthenticatorSetupExpiredError: refuseSetupExpired,
          }),
        ),
      disableAuthenticator: () => authenticators.disable,
    })
  }),
)

export const AuthenticatorControllerLayer = AuthenticatorControllerLayerNoDeps.pipe(
  Layer.provide([AuthenticatorServiceLayer, RecentLoginPolicyLayer]),
)
