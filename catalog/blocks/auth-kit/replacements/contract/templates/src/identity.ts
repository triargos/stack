import type { CurrentLogin } from "@repo/auth-kit/login"
import { NotLoggedInError } from "@repo/auth-kit/login-error"
import type { UserId } from "@repo/domain/user"
import { Context } from "effect"
import { HttpApiMiddleware } from "effect/http-api"

export type User = { readonly id: UserId; readonly email: string; readonly name: string }

export class CurrentUser extends Context.Service<CurrentUser, User>()(
  "@repo/contract/identity/CurrentUser",
) {}

/** Lets in who is logged in, and gives the endpoint `CurrentUser` and `CurrentLogin`. */
export class IdentityMiddleware extends HttpApiMiddleware.Service<
  IdentityMiddleware,
  { provides: CurrentUser | CurrentLogin }
>()("@repo/contract/identity/IdentityMiddleware", { error: NotLoggedInError }) {}
