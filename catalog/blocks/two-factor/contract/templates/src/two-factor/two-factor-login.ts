import * as AuthMethod from "@repo/auth-kit/auth-method"
import * as AuthPolicy from "@repo/auth-kit/auth-policy"
import { TwoFactorCode } from "@repo/domain/two-factor"
import { Schema } from "effect"
import { errorMessage } from "../error-message.ts"

export class TwoFactorCodeInvalidHttpError extends Schema.TaggedError<
  TwoFactorCodeInvalidHttpError,
  { readonly brand: unique symbol }
>()(
  "TwoFactorCodeInvalidHttpError",
  { message: errorMessage("This code is wrong or was used before.") },
  { httpApiStatus: 422 },
) {}

export const TwoFactorLogin = AuthMethod.make("TwoFactor", {
  secondFactor: true,
  confirm: {
    payload: Schema.Struct({ code: TwoFactorCode }),
    error: [TwoFactorCodeInvalidHttpError],
  },
})

export class TwoFactorRequiredHttpError extends Schema.TaggedError<
  TwoFactorRequiredHttpError,
  { readonly brand: unique symbol }
>()(
  "TwoFactorRequiredHttpError",
  { message: errorMessage("Enter the code from your authenticator app.") },
  { httpApiStatus: 403 },
) {}

export const TwoFactorPolicy = AuthPolicy.make("TwoFactor", { error: [TwoFactorRequiredHttpError] })
