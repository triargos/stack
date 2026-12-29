import * as AuthSessions from "@repo/auth-kit/auth-sessions"
import { SessionService } from "@repo/contract/identity"
import { Layer } from "effect"
import { BetterAuthSessionStoreLayer } from "../auth/infrastructure/better-auth-session-store.ts"
import { UserService, UserServiceLayer } from "../user/application/user-service.ts"

export const SessionServiceLayerNoDeps = AuthSessions.layer(SessionService, {
  findUser: (id) => UserService.use((users) => users.findById(id)),
})

export const SessionServiceLayer = SessionServiceLayerNoDeps.pipe(
  Layer.provide([UserServiceLayer, BetterAuthSessionStoreLayer]),
)
