import { CurrentUser, IdentityMiddleware, UnauthenticatedHttpError } from "@repo/contract/identity"
import { UserId } from "@repo/domain/user"
import { Config, DateTime, Effect, Layer, Option, String } from "effect"

const devUser = Effect.map(DateTime.now, (loggedInAt) =>
  CurrentUser.of({
    userId: UserId.make("dev-user"),
    email: "dev@example.com",
    name: "Dev User",
    loggedInAt,
  }),
)

/** `pnpm dev` serves the app at `https://<name>.localhost`, which only this machine reaches. */
const isDevelopment = Config.URL("BASE_URL").pipe(
  Config.option,
  Effect.map(Option.exists(({ hostname }) => String.endsWith(".localhost")(hostname))),
)

/**
 * Who the caller of the API is, until the `login` block replaces this file: under `pnpm dev` everyone is the same
 * user, and anywhere else nobody is.
 */
export const Identity = isDevelopment.pipe(
  Effect.map((development) =>
    IdentityMiddleware.of((httpEffect) =>
      development
        ? Effect.provideServiceEffect(httpEffect, CurrentUser, devUser)
        : Effect.fail(UnauthenticatedHttpError.make({})),
    ),
  ),
  Layer.effect(IdentityMiddleware),
)
