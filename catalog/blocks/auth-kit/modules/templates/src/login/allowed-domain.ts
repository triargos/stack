import type { EmailAddress } from "@repo/auth-kit/login"
import { DomainNotAllowedHttpError } from "@repo/contract/login-policies"
import { Array, Config, Effect, Schema, String } from "effect"

const EmailDomain = Schema.String.check(
  Schema.isPattern(/^(\*|[a-z0-9-]+(\.[a-z0-9-]+)+)$/, {
    message: "Expected a domain such as example.com, in lower case, or *",
  }),
)

export const LoginEmailDomains = Config.Array(EmailDomain, "LOGIN_EMAIL_DOMAINS")

export type RequireAllowedDomainInput = {
  readonly email: EmailAddress
  readonly domains: ReadonlyArray<string>
}

/** `AllowedDomainPolicy` requires this when someone confirms a login. A method that sends an email requires it before that too. */
export const requireAllowedDomain = ({ email, domains }: RequireAllowedDomainInput) => {
  const isAllowed = Array.contains(domains, "*") || Array.contains(domains, String.replace(email, /^.*@/, ""))

  return isAllowed ? Effect.void : DomainNotAllowedHttpError.make({})
}
