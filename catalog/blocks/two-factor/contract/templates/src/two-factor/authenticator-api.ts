import { AuthenticatorCode, RecoveryCode } from "@repo/domain/two-factor"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api"
import { IdentityMiddleware } from "../identity.ts"
import { RecentLoginPolicy } from "../login/login-policies.ts"
import { TwoFactorCodeInvalidHttpError } from "./two-factor-login.ts"
import { errorMessage } from "../error-message.ts"

export class AuthenticatorAlreadyEnabledHttpError extends Schema.TaggedError<
  AuthenticatorAlreadyEnabledHttpError,
  { readonly brand: unique symbol }
>()(
  "AuthenticatorAlreadyEnabledHttpError",
  {
    message: errorMessage(
      "Two-factor authentication is already on and cannot be set up twice. Please turn it off first.",
    ),
  },
  { httpApiStatus: 409 },
) {}

export class AuthenticatorSetupExpiredHttpError extends Schema.TaggedError<
  AuthenticatorSetupExpiredHttpError,
  { readonly brand: unique symbol }
>()(
  "AuthenticatorSetupExpiredHttpError",
  { message: errorMessage("This setup has expired and cannot be completed. Please start again.") },
  { httpApiStatus: 409 },
) {}

export class AuthenticatorApi extends HttpApiGroup.make("authenticator")
  .add(
    HttpApiEndpoint.post("setUpAuthenticator", "/authenticator/set-up", {
      success: Schema.Struct({ uri: Schema.String }),
      error: AuthenticatorAlreadyEnabledHttpError,
    }),
    HttpApiEndpoint.post("enableAuthenticator", "/authenticator/enable", {
      payload: Schema.Struct({ code: AuthenticatorCode }),
      success: Schema.Struct({ recoveryCodes: Schema.Array(RecoveryCode) }),
      error: [TwoFactorCodeInvalidHttpError, AuthenticatorSetupExpiredHttpError],
    }),
    HttpApiEndpoint.post("disableAuthenticator", "/authenticator/disable", {
      success: HttpApiSchema.NoContent,
    }),
  )
  .middleware(RecentLoginPolicy.Require)
  .add(
    HttpApiEndpoint.get("getAuthenticator", "/authenticator", {
      success: Schema.Struct({ enabled: Schema.Boolean }),
    }),
  )
  .middleware(IdentityMiddleware) {}
