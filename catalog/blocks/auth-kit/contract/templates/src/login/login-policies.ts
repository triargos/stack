import * as AuthPolicy from "@repo/auth-kit/auth-policy"
import { Schema } from "effect"
import { errorMessage } from "../error-message.ts"

export class DomainNotAllowedHttpError extends Schema.TaggedError<
  DomainNotAllowedHttpError,
  { readonly brand: unique symbol }
>()(
  "DomainNotAllowedHttpError",
  { message: errorMessage("Addresses of this domain can't log in here.") },
  { httpApiStatus: 403 },
) {}

export const AllowedDomainPolicy = AuthPolicy.make("AllowedDomain", { error: [DomainNotAllowedHttpError] })

export class RegistrationClosedHttpError extends Schema.TaggedError<
  RegistrationClosedHttpError,
  { readonly brand: unique symbol }
>()(
  "RegistrationClosedHttpError",
  { message: errorMessage("There is no account for this address, and registration is closed.") },
  { httpApiStatus: 403 },
) {}

export const RegistrationPolicy = AuthPolicy.make("Registration", { error: [RegistrationClosedHttpError] })

export class LoginNotRecentHttpError extends Schema.TaggedError<
  LoginNotRecentHttpError,
  { readonly brand: unique symbol }
>()(
  "LoginNotRecentHttpError",
  { message: errorMessage("Confirm that it's you to continue."), email: Schema.String },
  { httpApiStatus: 401 },
) {}

/** For a sensitive endpoint: `.middleware(RecentLoginPolicy.Require)`. */
export const RecentLoginPolicy = AuthPolicy.make("RecentLogin", { error: [LoginNotRecentHttpError] })
