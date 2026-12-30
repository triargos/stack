import { Array, Config, Effect, Layer, Schema } from "effect"
import { Aead, SecureRandom } from "effect/crypto"
import { Base64 } from "effect/encoding"
import { EncryptionService } from "../application/encryption-service.ts"

const algorithm = Aead.aes256Gcm

const encoder = new TextEncoder()

const decoder = new TextDecoder()

/** The first of `ENCRYPTION_KEYS` encrypts, all of them decrypt: a new key goes in front of the old one. */
const make = Effect.gen(function* () {
  const aead = yield* Aead.Aead
  const secureRandom = yield* SecureRandom.SecureRandom
  const keys = yield* Config.Array(Schema.AeadKeyFromBytes(algorithm), "ENCRYPTION_KEYS")
  const newestKey = yield* Effect.fromOption(Array.head(keys))

  return EncryptionService.of({
    encrypt: Effect.fn("AesEncryptionService.encrypt")(function* <A>(
      schema: Schema.Codec<A, Schema.Json>,
      value: A,
    ) {
      const text = yield* Schema.encodeEffect(Schema.fromJsonString(schema))(value)
      const nonce = yield* secureRandom.randomBytes(algorithm.nonceLength)

      const ciphertext = yield* aead.encrypt(newestKey, encoder.encode(text), { nonce })

      return Base64.encode(Uint8Array.from([...nonce, ...ciphertext]))
    }, Effect.orDie),

    decrypt: Effect.fn("AesEncryptionService.decrypt")(function* <A>(
      schema: Schema.Codec<A, Schema.Json>,
      encrypted: string,
    ) {
      const bytes = yield* Effect.fromResult(Base64.decode(encrypted))
      const nonce = bytes.slice(0, algorithm.nonceLength)
      const ciphertext = bytes.slice(algorithm.nonceLength)

      const text = yield* Effect.firstSuccessOf(
        Array.map(keys, (key) => aead.decrypt(key, ciphertext, { nonce })),
      )

      return yield* Schema.decodeEffect(Schema.fromJsonString(schema))(decoder.decode(text))
    }, Effect.orDie),
  })
})

export const AesEncryptionServiceLayerNoDeps = Layer.effect(EncryptionService, make)

export const AesEncryptionServiceLayer = AesEncryptionServiceLayerNoDeps.pipe(
  Layer.provide(Aead.layerWebCrypto),
  Layer.provide(SecureRandom.layerWebCrypto),
)
