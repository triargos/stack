import { Context, Effect, type Option, Schema } from "effect"
import * as AuthSessions from "../src/AuthSessions.ts"
import { EmailAddress } from "../src/login.ts"

export const User = Schema.Struct({
  id: Schema.String,
  email: EmailAddress,
  role: Schema.Literals(["member", "admin"]),
  tenant: Schema.String,
})

export type User = typeof User.Type

export class CurrentUser extends Context.Service<CurrentUser, User>()(
  "@repo/auth-kit/examples/app-sessions/CurrentUser",
) {}

/** @effect-expect-leaking HttpServerRequest */
export class AppSessions extends AuthSessions.Service<AppSessions>()("AppSessions", { user: CurrentUser }) {}

export class Users extends Context.Service<
  Users,
  {
    findById(id: string): Effect.Effect<Option.Option<User>>
    findByEmail(email: EmailAddress): Effect.Effect<Option.Option<User>>
    findOrCreate(email: EmailAddress): Effect.Effect<User>
  }
>()("@repo/auth-kit/examples/app-sessions/Users") {}

export const AppSessionsLayer = AuthSessions.layer(AppSessions, {
  findUser: (userId) => Users.use((users) => users.findById(userId)),
})
