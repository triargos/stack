import {
  AuthenticatorCode,
  bytesFromAuthenticatorSecret,
  type AuthenticatorSecret,
} from "@repo/domain/two-factor"
import { Context, DateTime, Effect, Layer, Number, String } from "effect"
import { Mac, SecureRandom } from "effect/crypto"

const TIME_STEP_SECONDS = 30

export type FindTimeStepInput = {
  readonly secret: AuthenticatorSecret
  readonly code: AuthenticatorCode
  readonly now: DateTime.Utc
}

const timeStepAt = (now: DateTime.Utc) => Math.floor(DateTime.toEpochMillis(now) / 1000 / TIME_STEP_SECONDS)

/** The codes of an authenticator app: RFC 6238, with the SHA-1, 6 digits and 30 seconds that every app speaks. */
export class AuthenticatorCodes extends Context.Service<AuthenticatorCodes>()(
  "@repo/modules/two-factor/application/authenticator-codes/AuthenticatorCodes",
  {
    make: Effect.gen(function* () {
      const mac = yield* Mac.Mac

      const authenticatorCodeAt = Effect.fn("AuthenticatorCodes.authenticatorCodeAt")(function* (
        secret: AuthenticatorSecret,
        timeStep: number,
      ) {
        const key = yield* Mac.key(Mac.hmacSha1, bytesFromAuthenticatorSecret(secret))
        const counter = new DataView(new ArrayBuffer(8))
        counter.setBigUint64(0, BigInt(timeStep))
        const tag = yield* mac.sign(key, new Uint8Array(counter.buffer))
        const view = new DataView(tag.buffer, tag.byteOffset)
        const offset = view.getUint8(19) % 16
        const number = (view.getUint32(offset) % 2 ** 31) % 1_000_000

        return AuthenticatorCode.make(String.padStart(6, "0")(`${number}`))
      }, Effect.orDie)

      return {
        authenticatorCodeAt,

        findTimeStep: Effect.fn("AuthenticatorCodes.findTimeStep")(function* (input: FindTimeStepInput) {
          const current = timeStepAt(input.now)

          return yield* Effect.findFirst(
            [current, Number.decrement(current), Number.increment(current)],
            (timeStep) =>
              Effect.map(authenticatorCodeAt(input.secret, timeStep), (code) => code === input.code),
          )
        }),
      }
    }),
  },
) {}

export const AuthenticatorCodesLayerNoDeps = Layer.effect(AuthenticatorCodes, AuthenticatorCodes.make)

export const AuthenticatorCodesLayer = AuthenticatorCodesLayerNoDeps.pipe(
  Layer.provide(Mac.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto))),
)
