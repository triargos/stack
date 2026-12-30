import * as AuthPolicy from "@repo/auth-kit/auth-policy"
import {
  AllowedDomainPolicy,
  DomainNotAllowedHttpError,
  LoginNotRecentHttpError,
  RecentLoginPolicy,
  RegistrationClosedHttpError,
  RegistrationPolicy,
} from "@repo/contract/login-policies"
import { Array, DateTime, Effect, Layer } from "effect"
import { UserService, UserServiceLayer } from "../user/application/user-service.ts"

export const AllowedDomainPolicyLayer = AuthPolicy.layer(AllowedDomainPolicy, ({ email }) =>
  UserService.use((users) => users.requireAllowedDomain(email)).pipe(
    Effect.catchTag("DomainNotAllowedError", () => DomainNotAllowedHttpError.make({})),
  ),
).pipe(Layer.provide(UserServiceLayer))

export const RegistrationPolicyLayer = AuthPolicy.layer(RegistrationPolicy, ({ email }) =>
  UserService.use((users) => users.requireRegistration(email)).pipe(
    Effect.catchTag("RegistrationClosedError", () => RegistrationClosedHttpError.make({})),
  ),
).pipe(Layer.provide(UserServiceLayer))

export const RecentLoginPolicyLayer = AuthPolicy.layer(
  RecentLoginPolicy,
  Effect.fnUntraced(function* ({ authentications, email }) {
    const now = yield* DateTime.now
    const oldest = DateTime.subtractDuration(now, "10 minutes")
    const isRecent = Array.some(authentications, ({ at }) => DateTime.isGreaterThan(at, oldest))

    return yield* isRecent ? Effect.void : LoginNotRecentHttpError.make({ email })
  }),
)
