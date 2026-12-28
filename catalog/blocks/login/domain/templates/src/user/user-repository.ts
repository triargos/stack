import { Context, type Effect, type Option } from "effect"
import type { EmailAddress } from "./email-address.ts"
import type { UserId } from "./user-id.ts"

export class UserRepository extends Context.Service<
  UserRepository,
  {
    findUserIdByEmail(input: { readonly email: EmailAddress }): Effect.Effect<Option.Option<UserId>>
    findOrInsertUserByEmail(input: { readonly email: EmailAddress }): Effect.Effect<UserId>
  }
>()("@repo/domain/user/user-repository/UserRepository") {}
