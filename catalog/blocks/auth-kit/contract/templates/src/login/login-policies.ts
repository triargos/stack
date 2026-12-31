import * as AuthPolicy from "@repo/auth-kit/auth-policy"
import { Schema } from "effect"
import { errorMessage } from "../error-message.ts"

export class DomainNotAllowedHttpError extends Schema.TaggedError<DomainNotAllowedHttpError>()(
  "DomainNotAllowedHttpError",
  {
    message: errorMessage(
      "Email addresses of this domain are not allowed to log in here. Please use a different address.",
    ),
  },
  { httpApiStatus: 403 },
) {}

export const AllowedDomainPolicy = AuthPolicy.make("AllowedDomain", { error: [DomainNotAllowedHttpError] })

export class RegistrationClosedHttpError extends Schema.TaggedError<RegistrationClosedHttpError>()(
  "RegistrationClosedHttpError",
  {
    message: errorMessage(
      "There is no account for this address, and new accounts cannot be created. Please use a different address.",
    ),
  },
  { httpApiStatus: 403 },
) {}

export const RegistrationPolicy = AuthPolicy.make("Registration", { error: [RegistrationClosedHttpError] })

export class LoggedInAsOtherPersonHttpError extends Schema.TaggedError<LoggedInAsOtherPersonHttpError>()(
  "LoggedInAsOtherPersonHttpError",
  {
    message: errorMessage(
      "This is not the account you are logged in with, and it cannot confirm that it is you. Please use your own, or log out first.",
    ),
  },
  { httpApiStatus: 403 },
) {}

/** Logging in again confirms who it is, and never changes it. */
export const SamePersonPolicy = AuthPolicy.make("SamePerson", { error: [LoggedInAsOtherPersonHttpError] })

export class LoginNotRecentHttpError extends Schema.TaggedError<LoginNotRecentHttpError>()(
  "LoginNotRecentHttpError",
  {
    message: errorMessage(
      "You logged in too long ago to do this. Please log in again to confirm that it is you.",
    ),
  },
  { httpApiStatus: 401 },
) {}

export const RecentLoginPolicy = AuthPolicy.make("RecentLogin", { error: [LoginNotRecentHttpError] })
