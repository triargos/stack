import { assert, it } from "@effect/vitest"
import { ConfigProvider, Context, DateTime, Effect, Exit, Layer, Redacted, Schema, String } from "effect"
import { Base64 } from "effect/encoding"
import { EncryptionService } from "../src/encryption/application/encryption-service.ts"
import { AesEncryptionServiceLayer } from "../src/encryption/infrastructure/aes-encryption-service.ts"

const key = Base64.encode(new Uint8Array(32).fill(1))

const otherKey = Base64.encode(new Uint8Array(32).fill(2))

const encryptionWith = (encryptionKey: string) =>
  AesEncryptionServiceLayer.pipe(
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ ENCRYPTION_KEY: encryptionKey }))),
    Layer.build,
    Effect.map(Context.get(EncryptionService)),
  )

const Tokens = Schema.Struct({
  access: Schema.RedactedFromValue(Schema.String),
  expiresAt: Schema.DateTimeUtcFromString,
})

const value = Tokens.make({ access: Redacted.make("secret"), expiresAt: DateTime.makeUnsafe(0) })

it.effect("reads what it wrote, and nothing written with another key", () =>
  Effect.gen(function* () {
    const encryption = yield* encryptionWith(key)
    const other = yield* encryptionWith(otherKey)
    const encrypted = yield* encryption.encrypt(Tokens, value)
    const again = yield* encryption.encrypt(Tokens, value)
    assert.notStrictEqual(encrypted, again)
    const decrypted = yield* encryption.decrypt(Tokens, encrypted)
    assert.deepStrictEqual(decrypted, value)
    const withOtherKey = yield* Effect.exit(other.decrypt(Tokens, encrypted))
    assert.isTrue(Exit.hasDies(withOtherKey))
  }),
)

it.effect("reads nothing that was changed", () =>
  Effect.gen(function* () {
    const encryption = yield* encryptionWith(key)
    const encrypted = yield* encryption.encrypt(Tokens, value)
    const other = String.startsWith("A")(encrypted) ? "B" : "A"

    const changed = yield* Effect.exit(encryption.decrypt(Tokens, `${other}${String.slice(1)(encrypted)}`))

    assert.isTrue(Exit.hasDies(changed))
  }),
)
