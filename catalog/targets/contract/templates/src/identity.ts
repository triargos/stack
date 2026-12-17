import type { UserId } from "@repo/domain/user"
import { Context, Effect, Schema } from "effect"
import { HttpApiMiddleware } from "effect/http-api"

/** The user a request acts for. The identity middleware provides it to every endpoint behind it. */
export class CurrentUser extends Context.Service<
  CurrentUser,
  { readonly userId: UserId; readonly email: string; readonly name: string }
>()("@repo/contract/identity/CurrentUser") {}

export class UnauthenticatedHttpError extends Schema.TaggedError<
  UnauthenticatedHttpError,
  { readonly brand: unique symbol }
>()(
  "UnauthenticatedHttpError",
  { message: Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed("Sign in to continue."))) },
  { httpApiStatus: 401 },
) {}

/** Identifies the caller. The server picks the adapter; groups that act for a user add this middleware. */
export class IdentityMiddleware extends HttpApiMiddleware.Service<
  IdentityMiddleware,
  { provides: CurrentUser }
>()("IdentityMiddleware", { error: UnauthenticatedHttpError }) {}
