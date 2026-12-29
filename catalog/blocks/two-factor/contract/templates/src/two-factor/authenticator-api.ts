import { AuthenticatorCode, RecoveryCode } from "@repo/domain/two-factor"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api"
import { IdentityMiddleware } from "../identity.ts"
import { RecentLoginPolicy } from "../login/login-policies.ts"
import { TwoFactorCodeInvalidError } from "./two-factor-login.ts"
import { errorMessage } from "../error-message.ts"

export class AuthenticatorAlreadyEnabledError extends Schema.TaggedError<
  AuthenticatorAlreadyEnabledError,
  { readonly brand: unique symbol }
>()(
  "AuthenticatorAlreadyEnabledError",
  { message: errorMessage("Two-factor authentication is on already.") },
  { httpApiStatus: 409 },
) {}

export class AuthenticatorSetupOverError extends Schema.TaggedError<
  AuthenticatorSetupOverError,
  { readonly brand: unique symbol }
>()(
  "AuthenticatorSetupOverError",
  { message: errorMessage("This setup is over. Start again.") },
  { httpApiStatus: 409 },
) {}

export class AuthenticatorApi extends HttpApiGroup.make("authenticator")
  .add(
    HttpApiEndpoint.post("setUpAuthenticator", "/authenticator/set-up", {
      success: Schema.Struct({ uri: Schema.String }),
      error: AuthenticatorAlreadyEnabledError,
    }),
    HttpApiEndpoint.post("enableAuthenticator", "/authenticator/enable", {
      payload: Schema.Struct({ code: AuthenticatorCode }),
      success: Schema.Struct({ recoveryCodes: Schema.Array(RecoveryCode) }),
      error: [TwoFactorCodeInvalidError, AuthenticatorSetupOverError],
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
