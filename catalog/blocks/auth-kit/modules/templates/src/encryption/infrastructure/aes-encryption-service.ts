import { Config, Effect, Layer, Schema } from "effect"
import { Aead, SecureRandom } from "effect/crypto"
import { Base64 } from "effect/encoding"
import { EncryptionService } from "../application/encryption-service.ts"

const algorithm = Aead.aes256Gcm

const encoder = new TextEncoder()

const decoder = new TextDecoder()

const toJsonText = <A>(schema: Schema.Codec<A, unknown>) =>
  schema.pipe(Schema.toCodecJson, Schema.fromJsonString)

const make = Effect.gen(function* () {
  const aead = yield* Aead.Aead
  const secureRandom = yield* SecureRandom.SecureRandom
  const key = yield* Config.schema(Schema.AeadKeyFromBytes(algorithm), "ENCRYPTION_KEY")

  return EncryptionService.of({
    encrypt: Effect.fn("AesEncryptionService.encrypt")(function* <A>(
      schema: Schema.Codec<A, unknown>,
      value: A,
    ) {
      const text = yield* Schema.encodeEffect(toJsonText(schema))(value)
      const nonce = yield* secureRandom.randomBytes(algorithm.nonceLength)

      const ciphertext = yield* aead.encrypt(key, encoder.encode(text), { nonce })

      return Base64.encode(Uint8Array.from([...nonce, ...ciphertext]))
    }, Effect.orDie),

    decrypt: Effect.fn("AesEncryptionService.decrypt")(function* <A>(
      schema: Schema.Codec<A, unknown>,
      encrypted: string,
    ) {
      const bytes = yield* Effect.fromResult(Base64.decode(encrypted))
      const nonce = bytes.slice(0, algorithm.nonceLength)
      const ciphertext = bytes.slice(algorithm.nonceLength)

      const text = yield* aead.decrypt(key, ciphertext, { nonce })

      return yield* Schema.decodeEffect(toJsonText(schema))(decoder.decode(text))
    }, Effect.orDie),
  })
})

export const AesEncryptionServiceLayerNoDeps = Layer.effect(EncryptionService, make)

export const AesEncryptionServiceLayer = AesEncryptionServiceLayerNoDeps.pipe(
  Layer.provide(Aead.layerWebCrypto),
  Layer.provide(SecureRandom.layerWebCrypto),
)
