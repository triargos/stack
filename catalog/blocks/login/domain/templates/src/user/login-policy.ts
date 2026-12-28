import { Array, Option, Result, Schema, String } from "effect"
import type { EmailAddress } from "./email-address.ts"
import { EmailDomainNotAllowedError, RegistrationClosedError } from "./user-error.ts"
import type { UserId } from "./user-id.ts"

/** The part after the `@`, or `*` for any. A subdomain is a domain of its own. */
export const EmailDomain = Schema.String.check(
  Schema.isPattern(/^(\*|[a-z0-9-]+(\.[a-z0-9-]+)+)$/, {
    message: "Expected a domain such as example.com, in lower case, or *",
  }),
)

export const Registration = Schema.Literals(["open", "closed"])

/** Who may log in, whatever the login method. */
export type LoginPolicy = {
  readonly emailDomains: ReadonlyArray<string>
  /** Whether a first login makes a user. */
  readonly registration: typeof Registration.Type
}

const isEmailDomainAllowed = ({ emailDomains }: LoginPolicy, email: EmailAddress) =>
  Array.contains(emailDomains, "*") || Array.contains(emailDomains, String.replace(email, /^.*@/, ""))

export const requireLoginAllowed = ({
  policy,
  email,
  userId,
}: {
  readonly policy: LoginPolicy
  readonly email: EmailAddress
  readonly userId: Option.Option<UserId>
}): Result.Result<void, EmailDomainNotAllowedError | RegistrationClosedError> => {
  if (!isEmailDomainAllowed(policy, email)) {
    return Result.fail(EmailDomainNotAllowedError.make({}))
  }

  if (policy.registration === "closed" && Option.isNone(userId)) {
    return Result.fail(RegistrationClosedError.make({}))
  }

  return Result.void
}
