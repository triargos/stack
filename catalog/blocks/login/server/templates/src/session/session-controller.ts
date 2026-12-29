import { Api } from "@repo/contract/api"
import { CurrentUser } from "@repo/contract/identity"
import { BetterAuthSessionsLayer } from "@repo/modules/better-auth-sessions"
import { Sessions } from "@repo/modules/sessions"
import { Effect, Layer } from "effect"
import { HttpApiBuilder } from "effect/http-api"

export const SessionControllerLayerNoDeps = HttpApiBuilder.group(
  Api,
  "session",
  Effect.fn(function* (handlers) {
    const sessions = yield* Sessions

    return handlers.handleAll({
      getCurrentUser: () => Effect.map(CurrentUser, ({ email, name }) => ({ email, name })),
      logOut: () => sessions.endSession,
      logOutOtherBrowsers: () => sessions.endOtherSessions,
    })
  }),
)

export const SessionControllerLayer = SessionControllerLayerNoDeps.pipe(
  Layer.provide(BetterAuthSessionsLayer),
)
