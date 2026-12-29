import { Array, Schema } from "effect"
import { UserId } from "../user/user-id.ts"

const base32 = Array.fromIterable("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")

const randomBase32 = (bytes: Uint8Array) =>
  Array.join(
    Array.map(Array.fromIterable(bytes), (byte) => base32[byte % 32] ?? "A"),
    "",
  )

export const AuthenticatorSecret = Schema.String.check(Schema.isPattern(/^[A-Z2-7]{32}$/)).pipe(
  Schema.brand("AuthenticatorSecret"),
)

export type AuthenticatorSecret = typeof AuthenticatorSecret.Type

export const authenticatorSecretFromRandom = (bytes: Uint8Array) =>
  AuthenticatorSecret.make(randomBase32(bytes))

export const bytesFromAuthenticatorSecret = (secret: AuthenticatorSecret) => {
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

export const RecoveryCode = Schema.String.check(Schema.isPattern(/^[A-Z2-7]{16}$/)).pipe(
  Schema.brand("RecoveryCode"),
)

export type RecoveryCode = typeof RecoveryCode.Type

export const recoveryCodeFromRandom = (bytes: Uint8Array) => RecoveryCode.make(randomBase32(bytes))

export const AuthenticatorCode = Schema.String.check(
  Schema.isPattern(/^\d{6}$/, { message: "Enter the 6 digits from your authenticator app." }),
).pipe(Schema.brand("AuthenticatorCode"))

export type AuthenticatorCode = typeof AuthenticatorCode.Type

export const TwoFactorCode = Schema.Union([AuthenticatorCode, RecoveryCode])

export type TwoFactorCode = typeof TwoFactorCode.Type

export const PendingAuthenticator = Schema.TaggedStruct("PendingAuthenticator", {
  userId: UserId,
  secret: AuthenticatorSecret,
})

export type PendingAuthenticator = typeof PendingAuthenticator.Type

export const EnabledAuthenticator = Schema.TaggedStruct("EnabledAuthenticator", {
  userId: UserId,
  secret: AuthenticatorSecret,
})

export type EnabledAuthenticator = typeof EnabledAuthenticator.Type

export type Authenticator = PendingAuthenticator | EnabledAuthenticator
