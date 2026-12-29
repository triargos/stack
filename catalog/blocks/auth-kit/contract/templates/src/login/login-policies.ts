import * as AuthPolicy from "@repo/auth-kit/auth-policy"
import { Schema } from "effect"
import { errorMessage } from "../error-message.ts"

export class DomainNotAllowedError extends Schema.TaggedError<
  DomainNotAllowedError,
  { readonly brand: unique symbol }
>()(
  "DomainNotAllowedError",
  { message: errorMessage("Addresses of this domain can't log in here.") },
  { httpApiStatus: 403 },
) {}

export const AllowedDomainPolicy = AuthPolicy.make("AllowedDomain", { error: [DomainNotAllowedError] })

export class RegistrationClosedError extends Schema.TaggedError<
  RegistrationClosedError,
  { readonly brand: unique symbol }
>()(
  "RegistrationClosedError",
  { message: errorMessage("There is no account for this address, and registration is closed.") },
  { httpApiStatus: 403 },
) {}

export const RegistrationPolicy = AuthPolicy.make("Registration", { error: [RegistrationClosedError] })

export class LoginNotRecentError extends Schema.TaggedError<
  LoginNotRecentError,
  { readonly brand: unique symbol }
>()(
  "LoginNotRecentError",
  { message: errorMessage("Confirm that it's you to continue."), email: Schema.String },
  { httpApiStatus: 401 },
) {}

/** For a sensitive endpoint: `.middleware(RecentLoginPolicy.Require)`. */
export const RecentLoginPolicy = AuthPolicy.make("RecentLogin", { error: [LoginNotRecentError] })
