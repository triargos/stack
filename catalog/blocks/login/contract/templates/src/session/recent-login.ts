import type { UserId } from "@repo/domain/user"
import { Context, Effect, Schema } from "effect"
import { HttpApiMiddleware } from "effect/http-api"
import { CurrentUser } from "../identity.ts"

/** Only `RecentLoginMiddleware` provides it: an endpoint that forgets the middleware does not compile. */
export class RecentlyLoggedInUser extends Context.Service<
  RecentlyLoggedInUser,
  { readonly userId: UserId; readonly email: string }
>()("@repo/contract/session/recent-login/RecentlyLoggedInUser") {}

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

export class RecentLoginMiddleware extends HttpApiMiddleware.Service<
  RecentLoginMiddleware,
  { requires: CurrentUser; provides: RecentlyLoggedInUser }
>()("RecentLoginMiddleware", { error: RecentLoginRequiredHttpError }) {}
