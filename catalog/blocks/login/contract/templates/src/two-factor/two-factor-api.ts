import { AuthenticatorCode, RecoveryCode } from "@repo/domain/two-factor"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api"
import { IdentityMiddleware } from "../identity.ts"
import { RecentLoginMiddleware } from "../session/recent-login.ts"
import {
  TwoFactorAlreadyEnabledHttpError,
  TwoFactorCodeInvalidHttpError,
  TwoFactorSetupNotStartedHttpError,
} from "./two-factor-http-errors.ts"

export class TwoFactorApi extends HttpApiGroup.make("twoFactor")
  .add(
    HttpApiEndpoint.get("getTwoFactor", "/two-factor", {
      success: Schema.Struct({ enabled: Schema.Boolean }),
    }),
    /** `uri` is what an authenticator app reads from a QR code. */
    HttpApiEndpoint.post("startTwoFactorSetup", "/two-factor/setup", {
      success: Schema.Struct({ uri: Schema.String }),
      error: TwoFactorAlreadyEnabledHttpError,
    }).middleware(RecentLoginMiddleware),
    /** The only time anyone sees the recovery codes. */
    HttpApiEndpoint.post("enableTwoFactor", "/two-factor/enable", {
      payload: Schema.Struct({ code: AuthenticatorCode }),
      success: Schema.Struct({ recoveryCodes: Schema.Array(RecoveryCode) }),
      error: [TwoFactorCodeInvalidHttpError, TwoFactorSetupNotStartedHttpError],
    }).middleware(RecentLoginMiddleware),
    HttpApiEndpoint.post("disableTwoFactor", "/two-factor/disable", {
      success: HttpApiSchema.NoContent,
    }).middleware(RecentLoginMiddleware),
  )
  .middleware(IdentityMiddleware) {}
