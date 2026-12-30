import * as AuthMethod from "@repo/auth-kit/auth-method"
import * as AuthPolicy from "@repo/auth-kit/auth-policy"
import { CurrentLogin, hasAuthenticatedWith } from "@repo/auth-kit/login"
import {
  TwoFactorCodeInvalidHttpError,
  TwoFactorLogin,
  TwoFactorPolicy,
  TwoFactorRequiredHttpError,
} from "@repo/contract/two-factor-login"
import { Effect, Layer } from "effect"
import { AuthenticatorTwoFactorServiceLayer } from "./application/authenticator-two-factor-service.ts"
import { TwoFactorService } from "./application/two-factor-service.ts"

export const TwoFactorLoginLayerNoDeps = AuthMethod.secondFactorLayer(
  TwoFactorLogin,
  Effect.gen(function* () {
    const twoFactor = yield* TwoFactorService

    return {
      confirm: Effect.fnUntraced(function* ({ code }) {
        const { email } = yield* CurrentLogin

        yield* twoFactor
          .useCode(email, code)
          .pipe(Effect.catchTag("TwoFactorCodeInvalidError", () => TwoFactorCodeInvalidHttpError.make({})))
      }),
    } satisfies AuthMethod.SecondFactorHandlers<typeof TwoFactorLogin>
  }),
)

export const TwoFactorPolicyLayerNoDeps = AuthPolicy.layer(
  TwoFactorPolicy,
  Effect.gen(function* () {
    const twoFactor = yield* TwoFactorService

    return Effect.fnUntraced(function* (login) {
      const isMissing =
        !hasAuthenticatedWith(login, TwoFactorLogin) && (yield* twoFactor.isEnabled(login.email))

      return yield* isMissing ? TwoFactorRequiredHttpError.make({}) : Effect.void
    })
  }),
)

export const TwoFactorLoginLayer = TwoFactorLoginLayerNoDeps.pipe(
  Layer.provide(AuthenticatorTwoFactorServiceLayer),
)

export const TwoFactorPolicyLayer = TwoFactorPolicyLayerNoDeps.pipe(
  Layer.provide(AuthenticatorTwoFactorServiceLayer),
)
