import { assert, it } from "@effect/vitest"
import { ConfigProvider, Context, DateTime, Effect, Exit, Layer, Redacted, Schema, String } from "effect"
import { Base64 } from "effect/encoding"
import { EncryptionService } from "../src/encryption/application/encryption-service.ts"
import { AesEncryptionServiceLayer } from "../src/encryption/infrastructure/aes-encryption-service.ts"

const oldKey = Base64.encode(new Uint8Array(32).fill(1))

const newKey = Base64.encode(new Uint8Array(32).fill(2))

const encryptionWith = (keys: string) =>
  AesEncryptionServiceLayer.pipe(
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ ENCRYPTION_KEYS: keys }))),
    Layer.build,
    Effect.map(Context.get(EncryptionService)),
  )

const Tokens = Schema.Struct({
  access: Schema.RedactedFromValue(Schema.String),
  expiresAt: Schema.DateTimeUtcFromString,
})

const value = Tokens.make({ access: Redacted.make("secret"), expiresAt: DateTime.makeUnsafe(0) })

it.effect("reads what it wrote, after a new key came in front too", () =>
  Effect.gen(function* () {
    const before = yield* encryptionWith(oldKey)
    const after = yield* encryptionWith(`${newKey},${oldKey}`)
    const encrypted = yield* before.encrypt(Tokens, value)
    const again = yield* before.encrypt(Tokens, value)
    assert.notStrictEqual(encrypted, again)
    const decrypted = yield* after.decrypt(Tokens, encrypted)
    assert.deepStrictEqual(decrypted, value)

    const withNewKey = yield* after.encrypt(Tokens, value)
    const withOldKey = yield* Effect.exit(before.decrypt(Tokens, withNewKey))
    assert.isTrue(Exit.hasDies(withOldKey))
  }),
)

it.effect("reads nothing that was changed", () =>
  Effect.gen(function* () {
    const encryption = yield* encryptionWith(oldKey)
    const encrypted = yield* encryption.encrypt(Tokens, value)
    const other = String.startsWith("A")(encrypted) ? "B" : "A"

    const changed = yield* Effect.exit(encryption.decrypt(Tokens, `${other}${String.slice(1)(encrypted)}`))

    assert.isTrue(Exit.hasDies(changed))
  }),
)
