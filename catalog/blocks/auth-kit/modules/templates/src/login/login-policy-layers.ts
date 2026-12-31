import * as AuthPolicy from "@repo/auth-kit/auth-policy"
import {
  AllowedDomainPolicy,
  DomainNotAllowedHttpError,
  LoggedInAsOtherPersonHttpError,
  LoginNotRecentHttpError,
  RecentLoginPolicy,
  RegistrationClosedHttpError,
  RegistrationPolicy,
  SamePersonPolicy,
} from "@repo/contract/login-policies"
import { Array, DateTime, Effect, Layer, Option } from "effect"
import { SessionService } from "../session/application/session-service.ts"
import { BetterAuthSessionServiceLayer } from "../session/infrastructure/better-auth-session-service.ts"
import { UserService, UserServiceLayer } from "../user/application/user-service.ts"

export const AllowedDomainPolicyLayer = AuthPolicy.layer(
  AllowedDomainPolicy,
  Effect.gen(function* () {
    const users = yield* UserService

    return ({ email }) =>
      users
        .requireAllowedDomain(email)
        .pipe(Effect.catchTag("DomainNotAllowedError", () => DomainNotAllowedHttpError.make({})))
  }),
).pipe(Layer.provide(UserServiceLayer))

export const RegistrationPolicyLayer = AuthPolicy.layer(
  RegistrationPolicy,
  Effect.gen(function* () {
    const users = yield* UserService

    return ({ email }) =>
      users
        .requireRegistration(email)
        .pipe(Effect.catchTag("RegistrationClosedError", () => RegistrationClosedHttpError.make({})))
  }),
).pipe(Layer.provide(UserServiceLayer))

export const SamePersonPolicyLayer = AuthPolicy.layer(
  SamePersonPolicy,
  Effect.gen(function* () {
    const sessions = yield* SessionService

    return Effect.fnUntraced(function* ({ email }) {
      const session = yield* sessions.current
      const isOtherPerson = Option.exists(session, ({ login }) => login.email !== email)

      return yield* isOtherPerson ? LoggedInAsOtherPersonHttpError.make({}) : Effect.void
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
