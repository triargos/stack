import { CurrentUser, IdentityMiddleware, UnauthenticatedHttpError } from "@repo/contract/identity"
import {
  RecentlyLoggedInUser,
  RecentLoginMiddleware,
  RecentLoginRequiredHttpError,
} from "@repo/contract/recent-login"
import { isRecentLogin } from "@repo/domain/recent-login"
import { BetterAuthSessionsLayer } from "@repo/modules/better-auth-sessions"
import { Sessions } from "@repo/modules/sessions"
import { DateTime, Effect, Layer } from "effect"

export const SessionIdentityLayerNoDeps = Layer.effect(
  IdentityMiddleware,
  Effect.gen(function* () {
    const sessions = yield* Sessions

    const requireCurrentUser = sessions.findCurrentUser.pipe(
      Effect.flatMap(Effect.fromOption(() => UnauthenticatedHttpError.make({}))),
    )

    return IdentityMiddleware.of((httpEffect) =>
      Effect.provideServiceEffect(httpEffect, CurrentUser, requireCurrentUser),
    )
  }),
)

const requireRecentLogin = Effect.gen(function* () {
  const { userId, email, loggedInAt } = yield* CurrentUser
  const now = yield* DateTime.now

  return isRecentLogin({ loggedInAt, now })
    ? RecentlyLoggedInUser.of({ userId, email })
    : yield* RecentLoginRequiredHttpError.make({ email })
})

export const RecentLoginLayer = Layer.succeed(
  RecentLoginMiddleware,
  RecentLoginMiddleware.of((httpEffect) =>
    Effect.provideServiceEffect(httpEffect, RecentlyLoggedInUser, requireRecentLogin),
  ),
)

/** The session's user is the caller. */
export const SessionIdentityLayer = Layer.mergeAll(
  SessionIdentityLayerNoDeps.pipe(Layer.provide(BetterAuthSessionsLayer)),
  RecentLoginLayer,
)
