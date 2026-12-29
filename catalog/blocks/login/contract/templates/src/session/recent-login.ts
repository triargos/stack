import type { UserId } from "@repo/domain/user"
import { Context, Effect, Schema } from "effect"
import { HttpApiMiddleware } from "effect/http-api"
import { CurrentUser } from "../identity.ts"

/**
 * The user, who logged in minutes ago. Take them from here where a change needs a fresh session: only
 * `RecentLoginMiddleware` provides it, so an endpoint that forgets the middleware does not compile.
 */
export class RecentlyLoggedInUser extends Context.Service<
  RecentlyLoggedInUser,
  { readonly userId: UserId; readonly email: string }
>()("@repo/contract/session/recent-login/RecentlyLoggedInUser") {}

/** Like every 401, it asks the person to log in and the client to send the request again (RFC 9470). */
export class RecentLoginRequiredHttpError extends Schema.TaggedError<
  RecentLoginRequiredHttpError,
  { readonly brand: unique symbol }
>()(
  "RecentLoginRequiredHttpError",
  {
    message: Schema.String.pipe(
      Schema.withConstructorDefault(Effect.succeed("Confirm that it's you to continue.")),
    ),
    email: Schema.String,
  },
  { httpApiStatus: 401 },
) {}

/** Add it to an endpoint whose group has `IdentityMiddleware`. */
export class RecentLoginMiddleware extends HttpApiMiddleware.Service<
  RecentLoginMiddleware,
  { requires: CurrentUser; provides: RecentlyLoggedInUser }
>()("RecentLoginMiddleware", { error: RecentLoginRequiredHttpError }) {}
