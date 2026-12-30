import { assert, layer } from "@effect/vitest"
import { AuthenticatorCode, AuthenticatorSecret } from "@repo/domain/two-factor"
import { DateTime, Effect, Option } from "effect"
import {
  AuthenticatorCodes,
  AuthenticatorCodesLayer,
} from "../src/two-factor/application/authenticator-codes.ts"

// The secret and the codes are RFC 6238's test vectors for SHA-1, cut to 6 digits.
const secret = AuthenticatorSecret.make("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")

const vectors = [
  { seconds: 59, code: "287082" },
  { seconds: 1_111_111_109, code: "081804" },
  { seconds: 1_234_567_890, code: "005924" },
  { seconds: 20_000_000_000, code: "353130" },
]

layer(AuthenticatorCodesLayer)("AuthenticatorCodes", (it) => {
  it.effect.each(vectors)(
    "knows the code $code of second $seconds, one step around it",
    ({ seconds, code }) =>
      Effect.gen(function* () {
        const authenticatorCodes = yield* AuthenticatorCodes
        const timeStep = Math.floor(seconds / 30)

        const findTimeStepAfter = (delay: number) =>
          authenticatorCodes.findTimeStep({
            secret,
            code: AuthenticatorCode.make(code),
            now: DateTime.makeUnsafe((seconds + delay) * 1000),
          })

        const found = yield* Effect.forEach([-60, -30, 0, 30, 60], findTimeStepAfter, { concurrency: 1 })
        const step = Option.some(timeStep)
        assert.deepStrictEqual(found, [Option.none(), step, step, step, Option.none()])
      }),
  )
})
