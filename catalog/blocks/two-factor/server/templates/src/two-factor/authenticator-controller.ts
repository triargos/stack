import { Api } from "@repo/contract/api"
import { CurrentUser } from "@repo/contract/identity"
import { AuthenticatorService, AuthenticatorServiceLayer } from "@repo/modules/authenticator-service"
import { RecentLoginPolicyLayer } from "@repo/modules/login-policy-layers"
import { Effect, Layer } from "effect"
import { HttpApiBuilder } from "effect/http-api"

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
      setUpAuthenticator: () => Effect.map(authenticators.setUp, (uri) => ({ uri })),
      enableAuthenticator: ({ payload }) =>
        Effect.map(authenticators.enable(payload.code), (recoveryCodes) => ({ recoveryCodes })),
      disableAuthenticator: () => authenticators.disable,
    })
  }),
)

export const AuthenticatorControllerLayer = AuthenticatorControllerLayerNoDeps.pipe(
  Layer.provide([AuthenticatorServiceLayer, RecentLoginPolicyLayer]),
)
