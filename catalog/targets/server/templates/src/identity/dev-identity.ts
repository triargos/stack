import { UserId } from "@repo/domain/user"
import { CurrentUser, IdentityMiddleware } from "@repo/contract/identity"
import { Effect, Layer } from "effect"

const devUser = CurrentUser.of({
  userId: UserId.make("dev-user"),
  email: "dev@example.com",
  name: "Dev User",
})

/** Development identity: every request acts for the same fixed user. */
export const DevIdentity = Layer.succeed(
  IdentityMiddleware,
  IdentityMiddleware.of((httpEffect) => Effect.provideService(httpEffect, CurrentUser, devUser)),
)
