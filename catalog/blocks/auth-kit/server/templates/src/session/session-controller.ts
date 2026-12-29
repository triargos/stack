import { Api } from "@repo/contract/api"
import { CurrentUser, SessionService } from "@repo/contract/identity"
import { SessionServiceLayer } from "@repo/modules/session-service-layer"
import { Effect, Layer } from "effect"
import { HttpApiBuilder } from "effect/http-api"

export const SessionControllerLayerNoDeps = HttpApiBuilder.group(
  Api,
  "session",
  Effect.fn(function* (handlers) {
    const sessions = yield* SessionService

    return handlers.handleAll({
      getCurrentUser: () => Effect.map(CurrentUser, ({ email, name }) => ({ email, name })),
      logOut: () => sessions.end,
      logOutOtherBrowsers: () => sessions.endOthers,
    })
  }),
)

export const SessionControllerLayer = SessionControllerLayerNoDeps.pipe(Layer.provide(SessionServiceLayer))
