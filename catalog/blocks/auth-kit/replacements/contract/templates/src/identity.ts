import * as AuthSessions from "@repo/auth-kit/auth-sessions"
import type { UserId } from "@repo/domain/user"
import { Context } from "effect"

export type User = { readonly id: UserId; readonly email: string; readonly name: string }

export class CurrentUser extends Context.Service<CurrentUser, User>()(
  "@repo/contract/identity/CurrentUser",
) {}

/** @effect-expect-leaking HttpServerRequest */
export class SessionService extends AuthSessions.Service<SessionService>()("SessionService", {
  user: CurrentUser,
}) {}

export const IdentityMiddleware = SessionService.RequireLogin
