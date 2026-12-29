import type { EmailAddress } from "@repo/auth-kit/login"
import type { TwoFactorCodeInvalidError } from "@repo/contract/two-factor-login"
import type { TwoFactorCode } from "@repo/domain/two-factor"
import { Context, type Effect } from "effect"

/** What a login asks. How a person turns two-factor on is up to the layer. */
export class TwoFactorService extends Context.Service<
  TwoFactorService,
  {
    isEnabled(email: EmailAddress): Effect.Effect<boolean>
    /** Accepts each code once. */
    useCode(email: EmailAddress, code: TwoFactorCode): Effect.Effect<void, TwoFactorCodeInvalidError>
  }
>()("@repo/modules/two-factor/application/two-factor-service/TwoFactorService") {}
