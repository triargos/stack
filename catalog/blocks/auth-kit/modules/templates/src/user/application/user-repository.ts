import type { EmailAddress } from "@repo/auth-kit/login"
import type { User } from "@repo/contract/identity"
import { Context, type Effect, type Option } from "effect"

export class UserRepository extends Context.Service<
  UserRepository,
  {
    findById(id: string): Effect.Effect<Option.Option<User>>
    findByEmail(email: EmailAddress): Effect.Effect<Option.Option<User>>
    /** Only for an address that a login has confirmed. */
    findOrCreate(email: EmailAddress): Effect.Effect<User>
  }
>()("@repo/modules/user/application/user-repository/UserRepository") {}
