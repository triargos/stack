import { UserId } from "@repo/domain/user"
import { CurrentUser, IdentityMiddleware } from "@repo/contract/identity"
import { DateTime, Effect, Layer } from "effect"

const devUser = Effect.map(DateTime.now, (loggedInAt) =>
  CurrentUser.of({
    userId: UserId.make("dev-user"),
    email: "dev@example.com",
    name: "Dev User",
    loggedInAt,
  }),
)

/** Who the caller of the API is: everyone is the same user, until the `login` block replaces this file. */
export const Identity = Layer.succeed(
  IdentityMiddleware,
  IdentityMiddleware.of((httpEffect) => Effect.provideServiceEffect(httpEffect, CurrentUser, devUser)),
)
