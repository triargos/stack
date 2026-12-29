import { CurrentUser, IdentityMiddleware, UnauthenticatedHttpError } from "@repo/contract/identity"
import { UserId } from "@repo/domain/user"
import { AppEnvironment } from "@repo/modules/app-environment"
import { Effect, Layer } from "effect"

const devUser = CurrentUser.of({
  id: UserId.make("dev-user"),
  email: "dev@example.com",
  name: "Dev User",
})

const DevelopmentIdentityLayer = Layer.succeed(
  IdentityMiddleware,
  IdentityMiddleware.of((httpEffect) => Effect.provideService(httpEffect, CurrentUser, devUser)),
)

const NobodyIdentityLayer = Layer.succeed(
  IdentityMiddleware,
  IdentityMiddleware.of(() => Effect.fail(UnauthenticatedHttpError.make({}))),
)

const layers = { development: DevelopmentIdentityLayer, production: NobodyIdentityLayer }

export const IdentityLayer = AppEnvironment.pipe(
  Effect.map((environment) => layers[environment]),
  Layer.unwrap,
)
