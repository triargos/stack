import * as AuthMethod from "@repo/auth-kit/auth-method"
import * as AuthPolicy from "@repo/auth-kit/auth-policy"
import { CurrentLogin } from "@repo/auth-kit/login"
import { TwoFactorLogin, TwoFactorPolicy, TwoFactorRequiredError } from "@repo/contract/two-factor-login"
import { Effect, Layer } from "effect"
import { AuthStorageLayer } from "../auth/infrastructure/auth-storage.ts"
import { AuthenticatorTwoFactorServiceLayer } from "./application/authenticator-two-factor-service.ts"
import { TwoFactorService } from "./application/two-factor-service.ts"

export const TwoFactorLoginLayerNoDeps = AuthMethod.layer(TwoFactorLogin, {
  confirm: Effect.fnUntraced(function* ({ code }) {
    const { email } = yield* CurrentLogin
    const twoFactor = yield* TwoFactorService

    yield* twoFactor.useCode(email, code)
  }),
})

export const TwoFactorPolicyLayerNoDeps = AuthPolicy.layer(
  TwoFactorPolicy,
  Effect.fnUntraced(function* (login) {
    const twoFactor = yield* TwoFactorService
    const isMissing = !login.has(TwoFactorLogin) && (yield* twoFactor.isEnabled(login.email))

    return yield* isMissing ? TwoFactorRequiredError.make({}) : Effect.void
  }),
)

export const TwoFactorLoginLayer = TwoFactorLoginLayerNoDeps.pipe(
  Layer.provide([AuthenticatorTwoFactorServiceLayer, AuthStorageLayer]),
)

export const TwoFactorPolicyLayer = TwoFactorPolicyLayerNoDeps.pipe(
  Layer.provide(AuthenticatorTwoFactorServiceLayer),
)
