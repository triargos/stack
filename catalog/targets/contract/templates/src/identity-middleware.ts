import { Effect, Schema } from "effect"
import { HttpApiMiddleware } from "effect/http-api"
import { CurrentUser } from "./current-user.ts"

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
