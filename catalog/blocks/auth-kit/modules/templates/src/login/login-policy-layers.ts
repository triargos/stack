import * as AuthPolicy from "@repo/auth-kit/auth-policy"
import {
  AllowedDomainPolicy,
  LoggedInAsOtherUserHttpError,
  LoginNotRecentHttpError,
  RecentLoginPolicy,
  RegistrationClosedHttpError,
  RegistrationPolicy,
  SameUserPolicy,
} from "@repo/contract/login-policies"
import { Array, Config, DateTime, Effect, Layer, Option, Schema } from "effect"
import { LoginEmailDomains, requireAllowedDomain } from "./allowed-domain.ts"
import { SessionService } from "../session/application/session-service.ts"
import { BetterAuthSessionServiceLayer } from "../session/infrastructure/better-auth-session-service.ts"
import { UserService, UserServiceLayer } from "../user/application/user-service.ts"

export const AllowedDomainPolicyLayer = AuthPolicy.layer(
  AllowedDomainPolicy,
  Effect.map(
    LoginEmailDomains,
    (domains) =>
      ({ email }) =>
        requireAllowedDomain({ email, domains }),
  ),
)

const Registration = Schema.Literals(["open", "closed"])

export const RegistrationPolicyLayerNoDeps = AuthPolicy.layer(
  RegistrationPolicy,
  Effect.gen(function* () {
    const users = yield* UserService
    const registration = yield* Config.schema(Registration, "REGISTRATION")

    return Effect.fnUntraced(function* ({ email }) {
      const user = yield* users.findByEmail(email)
      const isAllowed = registration === "open" || Option.isSome(user)

      return yield* isAllowed ? Effect.void : RegistrationClosedHttpError.make({})
    })
  }),
)

export const RegistrationPolicyLayer = RegistrationPolicyLayerNoDeps.pipe(Layer.provide(UserServiceLayer))

export const SameUserPolicyLayer = AuthPolicy.layer(
  SameUserPolicy,
  Effect.gen(function* () {
    const sessions = yield* SessionService

    return Effect.fnUntraced(function* ({ email }) {
      const session = yield* sessions.current
      const isOtherUser = Option.exists(session, ({ login }) => login.email !== email)

      return yield* isOtherUser ? LoggedInAsOtherUserHttpError.make({}) : Effect.void
    })
  }),
).pipe(Layer.provide(BetterAuthSessionServiceLayer))

export const RecentLoginPolicyLayer = AuthPolicy.layer(
  RecentLoginPolicy,
  Effect.succeed(
    Effect.fnUntraced(function* ({ authentications }) {
      const now = yield* DateTime.now
      const oldest = DateTime.subtractDuration(now, "10 minutes")
      const isRecent = Array.some(authentications, ({ at }) => DateTime.isGreaterThan(at, oldest))

      return yield* isRecent ? Effect.void : LoginNotRecentHttpError.make({})
    }),
  ),
)
