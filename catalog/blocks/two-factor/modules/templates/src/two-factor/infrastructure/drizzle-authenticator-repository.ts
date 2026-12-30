import { authenticatorTable } from "@repo/db/authenticator-table"
import { Db, DbLayer } from "@repo/db/db"
import { AuthenticatorRepository } from "@repo/domain/authenticator-repository"
import { AuthenticatorSecret, EnabledAuthenticator, PendingAuthenticator } from "@repo/domain/two-factor"
import { UserId } from "@repo/domain/user"
import { and, eq, isNotNull, isNull, lt, sql } from "drizzle-orm"
import { Array, DateTime, Effect, Layer, Option } from "effect"
import { EncryptionService } from "../../encryption/application/encryption-service.ts"
import { AesEncryptionServiceLayer } from "../../encryption/infrastructure/aes-encryption-service.ts"

type AuthenticatorRow = typeof authenticatorTable.$inferSelect

const make = Effect.gen(function* () {
  const db = yield* Db
  const encryption = yield* EncryptionService
  const returning = { userId: authenticatorTable.userId }

  const findRow = Effect.fnUntraced(function* (userId: UserId) {
    const rows = yield* db.select().from(authenticatorTable).where(eq(authenticatorTable.userId, userId))

    return Array.head(rows)
  }, Effect.orDie)

  const createAuthenticatorFromRow = Effect.fnUntraced(function* (row: AuthenticatorRow) {
    const userId = UserId.make(row.userId)
    const secret = yield* encryption.decrypt(AuthenticatorSecret, row.encryptedSecret)
    const fields = { userId, secret }

    return row.enabledAt === null ? PendingAuthenticator.make(fields) : EnabledAuthenticator.make(fields)
  })

  return AuthenticatorRepository.of({
    // Reads no secret, so that it still answers when the key for it is gone.
    isEnabled: Effect.fn("DrizzleAuthenticatorRepository.isEnabled")(function* (userId) {
      const enabled = yield* db
        .select(returning)
        .from(authenticatorTable)
        .where(and(eq(authenticatorTable.userId, userId), isNotNull(authenticatorTable.enabledAt)))

      return Array.isReadonlyArrayNonEmpty(enabled)
    }, Effect.orDie),
    findByUserId: Effect.fn("DrizzleAuthenticatorRepository.findByUserId")(function* (userId) {
      const row = yield* findRow(userId)

      return yield* row.pipe(Option.map(createAuthenticatorFromRow), Effect.transposeOption)
    }),
    savePending: Effect.fn("DrizzleAuthenticatorRepository.savePending")(function* ({ userId, secret }) {
      const encryptedSecret = yield* encryption.encrypt(AuthenticatorSecret, secret)

      const saved = yield* db
        .insert(authenticatorTable)
        .values({ userId, encryptedSecret })
        .onConflictDoUpdate({
          target: authenticatorTable.userId,
          set: { encryptedSecret },
          setWhere: isNull(authenticatorTable.enabledAt),
        })
        .returning(returning)

      return Array.isReadonlyArrayNonEmpty(saved)
    }, Effect.orDie),
    enable: Effect.fn("DrizzleAuthenticatorRepository.enable")(
      function* ({ pending, timeStep, recoveryCodeHashes }) {
        const row = yield* findRow(pending.userId).pipe(Effect.flatMap(Effect.fromOption))
        const { secret } = yield* createAuthenticatorFromRow(row)

        if (secret !== pending.secret) {
          return false
        }

        const enabled = yield* db
          .update(authenticatorTable)
          .set({
            enabledAt: yield* DateTime.nowAsDate,
            lastTimeStep: timeStep,
            recoveryCodeHashes: [...recoveryCodeHashes],
          })
          .where(
            and(
              eq(authenticatorTable.userId, pending.userId),
              eq(authenticatorTable.encryptedSecret, row.encryptedSecret),
              isNull(authenticatorTable.enabledAt),
            ),
          )
          .returning(returning)
          .pipe(Effect.orDie)

        return Array.isReadonlyArrayNonEmpty(enabled)
      },
      Effect.catchTag("NoSuchElementError", () => Effect.succeed(false)),
    ),
    delete: Effect.fn("DrizzleAuthenticatorRepository.delete")(function* (userId) {
      const deleted = yield* db
        .delete(authenticatorTable)
        .where(eq(authenticatorTable.userId, userId))
        .returning({ enabledAt: authenticatorTable.enabledAt })

      return Array.some(deleted, ({ enabledAt }) => enabledAt !== null)
    }, Effect.orDie),
    useTimeStep: Effect.fn("DrizzleAuthenticatorRepository.useTimeStep")(function* ({ userId, timeStep }) {
      const used = yield* db
        .update(authenticatorTable)
        .set({ lastTimeStep: timeStep })
        .where(and(eq(authenticatorTable.userId, userId), lt(authenticatorTable.lastTimeStep, timeStep)))
        .returning(returning)

      return Array.isReadonlyArrayNonEmpty(used)
    }, Effect.orDie),
    useRecoveryCode: Effect.fn("DrizzleAuthenticatorRepository.useRecoveryCode")(function* ({
      userId,
      recoveryCodeHash,
    }) {
      const { recoveryCodeHashes } = authenticatorTable

      const used = yield* db
        .update(authenticatorTable)
        .set({ recoveryCodeHashes: sql`array_remove(${recoveryCodeHashes}, ${recoveryCodeHash})` })
        .where(
          and(eq(authenticatorTable.userId, userId), sql`${recoveryCodeHash} = any(${recoveryCodeHashes})`),
        )
        .returning(returning)

      return Array.isReadonlyArrayNonEmpty(used)
    }, Effect.orDie),
  })
})

export const DrizzleAuthenticatorRepositoryLayerNoDeps = Layer.effect(AuthenticatorRepository, make)

export const DrizzleAuthenticatorRepositoryLayer = DrizzleAuthenticatorRepositoryLayerNoDeps.pipe(
  Layer.provide([DbLayer, AesEncryptionServiceLayer]),
)
