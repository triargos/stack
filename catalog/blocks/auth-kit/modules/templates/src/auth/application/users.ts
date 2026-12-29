import type { EmailAddress } from "@repo/auth-kit/login"
import type { UserId } from "@repo/domain/user"
import { Context, type Effect, type Option } from "effect"

export type User = { readonly id: UserId; readonly email: string; readonly name: string }

export class Users extends Context.Service<
  Users,
  {
    /** Only for an address that a login has confirmed. */
    findOrCreate(email: EmailAddress): Effect.Effect<User>
    findById(id: string): Effect.Effect<Option.Option<User>>
  }
>()("@repo/modules/auth/application/users") {}
