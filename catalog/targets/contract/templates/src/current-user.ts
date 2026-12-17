import type { UserId } from "@repo/domain"
import { Context } from "effect"

/** The user a request acts for. The identity middleware provides it to every endpoint behind it. */
export class CurrentUser extends Context.Service<
  CurrentUser,
  { readonly userId: UserId; readonly email: string; readonly name: string }
>()("@repo/contract/current-user/CurrentUser") {}
