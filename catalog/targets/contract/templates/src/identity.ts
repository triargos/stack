import type { UserId } from "@repo/domain/user"
import { Context, type DateTime, Effect, Schema } from "effect"
import { HttpApiMiddleware } from "effect/http-api"

export class CurrentUser extends Context.Service<
  CurrentUser,
  {
    readonly userId: UserId
    readonly email: string
    readonly name: string
    readonly loggedInAt: DateTime.Utc
  }
>()("@repo/contract/identity/CurrentUser") {}

export class UnauthenticatedHttpError extends Schema.TaggedError<
  UnauthenticatedHttpError,
  { readonly brand: unique symbol }
>()(
  "UnauthenticatedHttpError",
  { message: Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed("Log in to continue."))) },
  { httpApiStatus: 401 },
) {}

export class IdentityMiddleware extends HttpApiMiddleware.Service<
  IdentityMiddleware,
  { provides: CurrentUser }
>()("IdentityMiddleware", { error: UnauthenticatedHttpError }) {}
