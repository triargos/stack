import { assert, it } from "@effect/vitest"
import { ConfigProvider, Context, Effect, Exit, Layer, String } from "effect"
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

const place = "table.column:1"

it.effect("reads what it wrote, after a new key came in front too", () =>
  Effect.gen(function* () {
    const before = yield* encryptionWith(oldKey)
    const after = yield* encryptionWith(`${newKey},${oldKey}`)
    const encrypted = yield* before.encrypt({ text: "secret", place })
    const again = yield* before.encrypt({ text: "secret", place })
    assert.notStrictEqual(encrypted, again)
    const text = yield* after.decrypt({ encrypted, place })
    assert.strictEqual(text, "secret")

    const withNewKey = yield* after.encrypt({ text: "secret", place })
    const withOldKey = yield* Effect.exit(before.decrypt({ encrypted: withNewKey, place }))
    assert.isTrue(Exit.hasDies(withOldKey))
  }),
)

it.effect("reads nothing that was changed or moved to another place", () =>
  Effect.gen(function* () {
    const encryption = yield* encryptionWith(oldKey)
    const encrypted = yield* encryption.encrypt({ text: "secret", place })
    const moved = yield* Effect.exit(encryption.decrypt({ encrypted, place: "table.column:2" }))
    assert.isTrue(Exit.hasDies(moved))
    const other = String.startsWith("A")(encrypted) ? "B" : "A"

    const changed = yield* Effect.exit(
      encryption.decrypt({ encrypted: `${other}${String.slice(1)(encrypted)}`, place }),
    )

    assert.isTrue(Exit.hasDies(changed))
  }),
)
