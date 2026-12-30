import { Array, Config, DateTime, Effect, Schema, SchemaTransformation, String } from "effect"
import * as AuthPolicy from "../src/auth-policy.ts"
import { EmailAddress, hasAuthenticatedWith } from "../src/login.ts"
import { AuthenticatorService, AuthenticatorLogin } from "./authenticator-login.ts"

export class DomainNotAllowedError extends Schema.TaggedError<DomainNotAllowedError>()(
  "DomainNotAllowedError",
  {},
  { httpApiStatus: 403 },
) {}

export const AllowedDomainPolicy = AuthPolicy.make("AllowedDomain", { error: [DomainNotAllowedError] })

const EmailDomain = Schema.Trim.pipe(Schema.decode(SchemaTransformation.toLowerCase()))

export const AllowedDomainPolicyLayer = AuthPolicy.layer(
  AllowedDomainPolicy,
  Effect.gen(function* () {
    const domains = yield* Config.Array(EmailDomain, "LOGIN_EMAIL_DOMAINS")

    return Effect.fnUntraced(function* ({ email }) {
      const isAllowed = Array.some(domains, (domain) => String.endsWith(`@${domain}`)(email))

      return yield* isAllowed ? Effect.void : DomainNotAllowedError.make({})
    })
  }),
)

export class TwoFactorRequiredError extends Schema.TaggedError<TwoFactorRequiredError>()(
  "TwoFactorRequiredError",
  {},
  { httpApiStatus: 403 },
) {}

export const TwoFactorPolicy = AuthPolicy.make("TwoFactor", { error: [TwoFactorRequiredError] })

export const TwoFactorPolicyLayer = AuthPolicy.layer(
  TwoFactorPolicy,
  Effect.gen(function* () {
    const authenticators = yield* AuthenticatorService

    return Effect.fnUntraced(function* (login) {
      const isEnabled = yield* authenticators.isEnabled(login.email)

      const isMissing = isEnabled && !hasAuthenticatedWith(login, AuthenticatorLogin)

      return yield* isMissing ? TwoFactorRequiredError.make({}) : Effect.void
    })
  }),
)

export class LoginNotRecentError extends Schema.TaggedError<LoginNotRecentError>()(
  "LoginNotRecentError",
  { email: EmailAddress },
  { httpApiStatus: 401 },
) {}

export const RecentLoginPolicy = AuthPolicy.make("RecentLogin", { error: [LoginNotRecentError] })

export const RecentLoginPolicyLayer = AuthPolicy.layer(
  RecentLoginPolicy,
  Effect.succeed(
    Effect.fnUntraced(function* ({ authentications, email }) {
      const now = yield* DateTime.now
      const oldest = DateTime.subtractDuration(now, "10 minutes")
      const isRecent = Array.some(authentications, ({ at }) => DateTime.isGreaterThan(at, oldest))

      return yield* isRecent ? Effect.void : LoginNotRecentError.make({ email })
    }),
  ),
)
