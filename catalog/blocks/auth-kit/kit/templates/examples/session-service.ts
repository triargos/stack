import { Context, Effect, type Option, Schema } from "effect"
import * as AuthSessions from "../src/auth-sessions.ts"
import { EmailAddress } from "../src/login.ts"

export const User = Schema.Struct({
  id: Schema.String,
  email: EmailAddress,
  role: Schema.Literals(["member", "admin"]),
  tenant: Schema.String,
})

export type User = typeof User.Type

export class CurrentUser extends Context.Service<CurrentUser, User>()(
  "@repo/auth-kit/examples/session-service/CurrentUser",
) {}

/** @effect-expect-leaking HttpServerRequest */
export class SessionService extends AuthSessions.Service<SessionService>()("SessionService", {
  user: CurrentUser,
}) {}

export class UserService extends Context.Service<
  UserService,
  {
    findById(id: string): Effect.Effect<Option.Option<User>>
    findByEmail(email: EmailAddress): Effect.Effect<Option.Option<User>>
    findOrCreate(email: EmailAddress): Effect.Effect<User>
  }
>()("@repo/auth-kit/examples/session-service/UserService") {}

export const SessionServiceLayer = AuthSessions.layer(SessionService, {
  findUser: (userId) => UserService.use((users) => users.findById(userId)),
})
