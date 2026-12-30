import { Array, Config, DateTime, Effect, Layer, Schema, SchemaTransformation, String } from "effect"
import * as AuthPolicy from "../src/auth-policy.ts"
import { EmailAddress, hasAuthenticatedWith } from "../src/login.ts"
import { AuthenticatorService, AuthenticatorLogin } from "./authenticator-login.ts"

export class DomainNotAllowedError extends Schema.TaggedError<
  DomainNotAllowedError,
  { readonly brand: unique symbol }
>()("DomainNotAllowedError", {}, { httpApiStatus: 403 }) {}

export const AllowedDomainPolicy = AuthPolicy.make("AllowedDomain", { error: [DomainNotAllowedError] })

const EmailDomain = Schema.Trim.pipe(Schema.decode(SchemaTransformation.toLowerCase()))

export const AllowedDomainPolicyLayer = Layer.unwrap(
  Effect.gen(function* () {
    const domains = yield* Config.Array(EmailDomain, "LOGIN_EMAIL_DOMAINS")

    return AuthPolicy.layer(
      AllowedDomainPolicy,
      Effect.fnUntraced(function* ({ email }) {
        const isAllowed = Array.some(domains, (domain) => String.endsWith(`@${domain}`)(email))

        return yield* isAllowed ? Effect.void : DomainNotAllowedError.make({})
      }),
    )
  }),
)

export class TwoFactorRequiredError extends Schema.TaggedError<
  TwoFactorRequiredError,
  { readonly brand: unique symbol }
>()("TwoFactorRequiredError", {}, { httpApiStatus: 403 }) {}

export const TwoFactorPolicy = AuthPolicy.make("TwoFactor", { error: [TwoFactorRequiredError] })

export const TwoFactorPolicyLayer = AuthPolicy.layer(
  TwoFactorPolicy,
  Effect.fnUntraced(function* (login) {
    const authenticators = yield* AuthenticatorService
    const isEnabled = yield* authenticators.isEnabled(login.email)

    const isMissing = isEnabled && !hasAuthenticatedWith(login, AuthenticatorLogin)

    return yield* isMissing ? TwoFactorRequiredError.make({}) : Effect.void
  }),
)

export class LoginNotRecentError extends Schema.TaggedError<
  LoginNotRecentError,
  { readonly brand: unique symbol }
>()("LoginNotRecentError", { email: EmailAddress }, { httpApiStatus: 401 }) {}

/** For a dangerous endpoint, with `.middleware(RecentLoginPolicy.Require)`. In a flow every login is recent. */
export const RecentLoginPolicy = AuthPolicy.make("RecentLogin", { error: [LoginNotRecentError] })

export const RecentLoginPolicyLayer = AuthPolicy.layer(
  RecentLoginPolicy,
  Effect.fnUntraced(function* ({ authentications, email }) {
    const now = yield* DateTime.now
    const oldest = DateTime.subtractDuration(now, "10 minutes")
    const isRecent = Array.some(authentications, ({ at }) => DateTime.isGreaterThan(at, oldest))

    return yield* isRecent ? Effect.void : LoginNotRecentError.make({ email })
  }),
)
