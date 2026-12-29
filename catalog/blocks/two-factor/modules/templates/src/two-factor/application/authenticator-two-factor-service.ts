import type { EmailAddress } from "@repo/auth-kit/login"
import { Effect, Layer } from "effect"
import { UserService, UserServiceLayer } from "../../user/application/user-service.ts"
import { AuthenticatorService, AuthenticatorServiceLayer } from "./authenticator-service.ts"
import { TwoFactorService } from "./two-factor-service.ts"
import { TwoFactorCodeInvalidError } from "@repo/contract/two-factor-login"

const make = Effect.gen(function* () {
  const users = yield* UserService
  const authenticators = yield* AuthenticatorService

  const findUserId = (email: EmailAddress) =>
    users.findByEmail(email).pipe(
      Effect.flatMap(Effect.fromOption),
      Effect.map(({ id }) => id),
    )

  return TwoFactorService.of({
    isEnabled: (email) =>
      findUserId(email).pipe(
        Effect.flatMap(authenticators.isEnabled),
        Effect.catchTag("NoSuchElementError", () => Effect.succeed(false)),
      ),
    useCode: (email, code) =>
      findUserId(email).pipe(
        Effect.catchTag("NoSuchElementError", () => TwoFactorCodeInvalidError.make({})),
        Effect.flatMap((userId) => authenticators.useCode(userId, code)),
      ),
  })
})

export const AuthenticatorTwoFactorServiceLayerNoDeps = Layer.effect(TwoFactorService, make)

export const AuthenticatorTwoFactorServiceLayer = AuthenticatorTwoFactorServiceLayerNoDeps.pipe(
  Layer.provide([UserServiceLayer, AuthenticatorServiceLayer]),
)
