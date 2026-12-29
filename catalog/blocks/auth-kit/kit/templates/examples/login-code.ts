import { Effect, Schema, String } from "effect"
import { SecureRandom } from "effect/crypto"

export const LoginCode = Schema.String.check(Schema.isPattern(/^\d{8}$/)).pipe(Schema.brand("LoginCode"))

export type LoginCode = typeof LoginCode.Type

export const freshLoginCode = Effect.gen(function* () {
  const secureRandom = yield* SecureRandom.SecureRandom
  const number = yield* secureRandom.intBetween(0, 99_999_999)

  return LoginCode.make(String.padStart(8, "0")(`${number}`))
})
