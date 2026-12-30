import { CurrentLogin } from "@repo/auth-kit/login"
import { NotLoggedInError } from "@repo/auth-kit/login-error"
import { CurrentUser, IdentityMiddleware } from "@repo/contract/identity"
import { SessionService } from "./application/session-service.ts"
import { BetterAuthSessionServiceLayer } from "./infrastructure/better-auth-session-service.ts"
import { Effect, Layer } from "effect"

export const IdentityLayerNoDeps = Layer.effect(
  IdentityMiddleware,
  Effect.gen(function* () {
    const sessions = yield* SessionService

    return Effect.fnUntraced(function* (endpoint) {
      const session = yield* sessions.current
      const { user, login } = yield* Effect.fromOption(session, () => NotLoggedInError.make({}))

      return yield* endpoint.pipe(
        Effect.provideService(CurrentUser, user),
        Effect.provideService(CurrentLogin, login),
      )
    })
  }),
)

export const IdentityLayer = IdentityLayerNoDeps.pipe(Layer.provide(BetterAuthSessionServiceLayer))
