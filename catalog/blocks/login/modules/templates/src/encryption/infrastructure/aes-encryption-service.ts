import { Array, Config, Effect, Layer, Redacted, Schema } from "effect"
import { Aead, SecureRandom } from "effect/crypto"
import { Base64 } from "effect/encoding"
import { type DecryptInput, type EncryptInput, EncryptionService } from "../application/encryption-service.ts"

const algorithm = Aead.aes256Gcm

const EncryptionKey = Schema.RedactedFromValue(
  Schema.Uint8ArrayFromBase64.check(
    Schema.makeFilter((bytes) => bytes.length === algorithm.keyLength || "Expected 32 bytes in Base64"),
  ),
)

const encoder = new TextEncoder()

const decoder = new TextDecoder()

/** The first of `ENCRYPTION_KEYS` encrypts, all of them decrypt: a new key goes in front of the old one. */
const make = Effect.gen(function* () {
  const aead = yield* Aead.Aead
  const secureRandom = yield* SecureRandom.SecureRandom
  const secrets = yield* Config.Array(EncryptionKey, "ENCRYPTION_KEYS")

  const keys = yield* Effect.forEach(secrets, (secret) => Aead.key(algorithm, Redacted.value(secret)), {
    concurrency: 1,
  })

  const newestKey = yield* Effect.fromOption(Array.head(keys))

  return EncryptionService.of({
    encrypt: Effect.fn("AesEncryptionService.encrypt")(function* ({ text, place }: EncryptInput) {
      const nonce = yield* secureRandom.randomBytes(algorithm.nonceLength)

      const ciphertext = yield* aead.encrypt(newestKey, encoder.encode(text), {
        nonce,
        aad: encoder.encode(place),
      })

      return Base64.encode(Uint8Array.from([...nonce, ...ciphertext]))
    }, Effect.orDie),

    decrypt: Effect.fn("AesEncryptionService.decrypt")(function* ({ encrypted, place }: DecryptInput) {
      const bytes = yield* Effect.fromResult(Base64.decode(encrypted))
      const nonce = bytes.slice(0, algorithm.nonceLength)
      const ciphertext = bytes.slice(algorithm.nonceLength)
      const aad = encoder.encode(place)

      const text = yield* Effect.firstSuccessOf(
        Array.map(keys, (key) => aead.decrypt(key, ciphertext, { nonce, aad })),
      )

      return decoder.decode(text)
    }, Effect.orDie),
  })
})

export const AesEncryptionServiceLayerNoDeps = Layer.effect(EncryptionService, make)

export const AesEncryptionServiceLayer = AesEncryptionServiceLayerNoDeps.pipe(
  Layer.provide(Aead.layerWebCrypto),
  Layer.provide(SecureRandom.layerWebCrypto),
)
