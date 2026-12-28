import { Array, Config, Context, Effect, Layer, Redacted, Schema } from "effect"
import { Aead, SecureRandom } from "effect/crypto"
import { Base64 } from "effect/encoding"

const algorithm = Aead.aes256Gcm

/** 32 random bytes in Base64: `openssl rand -base64 32`. */
const EncryptionKey = Schema.RedactedFromValue(
  Schema.Uint8ArrayFromBase64.check(
    Schema.makeFilter((bytes) => bytes.length === algorithm.keyLength || "Expected 32 bytes in Base64"),
  ),
)

export type EncryptInput = {
  readonly text: string
  /** Names the row and column it is for. Moved to another one, it does not decrypt. */
  readonly place: string
}

export type DecryptInput = { readonly encrypted: string; readonly place: string }

const encoder = new TextEncoder()

const decoder = new TextDecoder()

/**
 * For what the server must read again but the database must not reveal. What only needs a comparison is hashed instead.
 *
 * The first of `ENCRYPTION_KEYS` encrypts and all of them decrypt, so a new key goes in front of the old one.
 */
export class Encryption extends Context.Service<Encryption>()("@repo/modules/encryption/encryption", {
  make: Effect.gen(function* () {
    const aead = yield* Aead.Aead
    const secureRandom = yield* SecureRandom.SecureRandom
    const secrets = yield* Config.Array(EncryptionKey, "ENCRYPTION_KEYS")

    const keys = yield* Effect.forEach(secrets, (secret) => Aead.key(algorithm, Redacted.value(secret)), {
      concurrency: 1,
    })

    const newestKey = yield* Effect.fromOption(Array.head(keys))

    return {
      encrypt: Effect.fn("Encryption.encrypt")(function* ({ text, place }: EncryptInput) {
        const nonce = yield* secureRandom.randomBytes(algorithm.nonceLength)

        const ciphertext = yield* aead.encrypt(newestKey, encoder.encode(text), {
          nonce,
          aad: encoder.encode(place),
        })

        return Base64.encode(Uint8Array.from([...nonce, ...ciphertext]))
      }, Effect.orDie),

      /** Dies on a text that someone changed, or that no key of `ENCRYPTION_KEYS` made. */
      decrypt: Effect.fn("Encryption.decrypt")(function* ({ encrypted, place }: DecryptInput) {
        const bytes = yield* Effect.fromResult(Base64.decode(encrypted))
        const nonce = bytes.slice(0, algorithm.nonceLength)
        const ciphertext = bytes.slice(algorithm.nonceLength)
        const aad = encoder.encode(place)

        const text = yield* Effect.firstSuccessOf(
          Array.map(keys, (key) => aead.decrypt(key, ciphertext, { nonce, aad })),
        )

        return decoder.decode(text)
      }, Effect.orDie),
    }
  }),
}) {}

export const EncryptionLayerNoDeps = Layer.effect(Encryption, Encryption.make)

export const EncryptionLayer = EncryptionLayerNoDeps.pipe(
  Layer.provide(Aead.layerWebCrypto),
  Layer.provide(SecureRandom.layerWebCrypto),
)
