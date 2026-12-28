import { Array, Duration, Schema } from "effect"
import { UserId } from "../user/user-id.ts"

export const TWO_FACTOR_TRIES = 5

/** Used-up tries come back after this long. */
export const TWO_FACTOR_TRIES_DURATION = Duration.minutes(15)

const base32 = Array.fromIterable("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")

/** A Base32 character per byte, from five of its bits. */
const randomBase32 = (bytes: Uint8Array) =>
  Array.join(
    Array.map(Array.fromIterable(bytes), (byte) => base32[byte % 32] ?? "A"),
    "",
  )

/** What the server and the authenticator app share: 160 bits in Base32, as RFC 4226 recommends. */
export const TwoFactorSecret = Schema.String.check(Schema.isPattern(/^[A-Z2-7]{32}$/)).pipe(
  Schema.brand("TwoFactorSecret"),
)

export type TwoFactorSecret = typeof TwoFactorSecret.Type

/** From 32 random bytes. */
export const twoFactorSecretFromRandom = (bytes: Uint8Array) => TwoFactorSecret.make(randomBase32(bytes))

/** The secret's 20 bytes. */
export const bytesFromTwoFactorSecret = (secret: TwoFactorSecret) => {
  const bits = Array.flatMap(Array.fromIterable(secret), (character) => {
    const value = base32.indexOf(character)

    return Array.map([16, 8, 4, 2, 1], (bit) => ((value & bit) === 0 ? 0 : 1))
  })

  const bytes = Array.map(
    Array.chunksOf(bits, 8),
    Array.reduce(0, (byte, bit) => byte * 2 + bit),
  )

  return Uint8Array.from(bytes)
}

/** Logs a person in once when their authenticator app is lost. */
export const RecoveryCode = Schema.String.check(Schema.isPattern(/^[A-Z2-7]{16}$/)).pipe(
  Schema.brand("RecoveryCode"),
)

export type RecoveryCode = typeof RecoveryCode.Type

/** From 16 random bytes. */
export const recoveryCodeFromRandom = (bytes: Uint8Array) => RecoveryCode.make(randomBase32(bytes))

export const AuthenticatorCode = Schema.String.check(
  Schema.isPattern(/^\d{6}$/, { message: "Enter the 6 digits from your authenticator app." }),
).pipe(Schema.brand("AuthenticatorCode"))

export type AuthenticatorCode = typeof AuthenticatorCode.Type

/** What shows the second factor. */
export const TwoFactorCode = Schema.Union([AuthenticatorCode, RecoveryCode])

export type TwoFactorCode = typeof TwoFactorCode.Type

/** Protects nothing yet: first the person shows that their app has the secret. */
export const PendingTwoFactor = Schema.TaggedStruct("PendingTwoFactor", {
  userId: UserId,
  secret: TwoFactorSecret,
})

export type PendingTwoFactor = typeof PendingTwoFactor.Type

export const EnabledTwoFactor = Schema.TaggedStruct("EnabledTwoFactor", {
  userId: UserId,
  secret: TwoFactorSecret,
})

export type EnabledTwoFactor = typeof EnabledTwoFactor.Type

export type TwoFactor = PendingTwoFactor | EnabledTwoFactor
