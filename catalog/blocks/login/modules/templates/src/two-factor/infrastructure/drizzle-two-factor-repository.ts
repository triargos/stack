import { Db, DbLayer } from "@repo/db/db"
import { twoFactorTable } from "@repo/db/two-factor-table"
import {
  EnabledTwoFactor,
  PendingTwoFactor,
  TWO_FACTOR_TRIES,
  TWO_FACTOR_TRIES_DURATION,
  TwoFactorSecret,
} from "@repo/domain/two-factor"
import {
  TwoFactorAlreadyEnabledError,
  TwoFactorCodeInvalidError,
  TwoFactorSetupNotStartedError,
  TwoFactorTryLimitExceededError,
} from "@repo/domain/two-factor-error"
import { TwoFactorRepository } from "@repo/domain/two-factor-repository"
import { UserId } from "@repo/domain/user"
import { and, eq, gt, isNull, lt, lte, or, sql } from "drizzle-orm"
import { Array, DateTime, Effect, Layer, Option } from "effect"
import { EncryptionService } from "../../encryption/application/encryption-service.ts"
import { AesEncryptionServiceLayer } from "../../encryption/infrastructure/aes-encryption-service.ts"

type TwoFactorRow = typeof twoFactorTable.$inferSelect

const secretPlace = (userId: UserId) => `two_factor.encrypted_secret:${userId}`

const make = Effect.gen(function* () {
  const db = yield* Db
  const encryption = yield* EncryptionService
  const returning = { userId: twoFactorTable.userId }

  const twoFactorFromRow = Effect.fnUntraced(function* (row: TwoFactorRow) {
    const userId = UserId.make(row.userId)
    const text = yield* encryption.decrypt({ encrypted: row.encryptedSecret, place: secretPlace(userId) })
    const fields = { userId, secret: TwoFactorSecret.make(text) }

    return row.enabledAt === null ? PendingTwoFactor.make(fields) : EnabledTwoFactor.make(fields)
  })

  const findRow = Effect.fnUntraced(function* (userId: UserId) {
    const rows = yield* db
      .select()
      .from(twoFactorTable)
      .where(eq(twoFactorTable.userId, userId))
      .pipe(Effect.orDie)

    return Array.head(rows)
  })

  return TwoFactorRepository.of({
    findTwoFactorByUserId: Effect.fn("DrizzleTwoFactorRepository.findTwoFactorByUserId")(function* ({
      userId,
    }) {
      const row = yield* findRow(userId)

      return yield* row.pipe(Option.map(twoFactorFromRow), Effect.transposeOption)
    }),
    savePendingTwoFactor: Effect.fn("DrizzleTwoFactorRepository.savePendingTwoFactor")(function* ({ after }) {
      const encryptedSecret = yield* encryption.encrypt({
        text: after.secret,
        place: secretPlace(after.userId),
      })

      yield* db
        .insert(twoFactorTable)
        .values({ userId: after.userId, encryptedSecret, triesLeft: TWO_FACTOR_TRIES })
        .onConflictDoUpdate({
          target: twoFactorTable.userId,
          set: { encryptedSecret },
          setWhere: isNull(twoFactorTable.enabledAt),
        })
        .returning(returning)
        .pipe(
          Effect.orDie,
          Effect.filterOrFail(Array.isReadonlyArrayNonEmpty, () => TwoFactorAlreadyEnabledError.make({})),
        )
    }),
    enableTwoFactor: Effect.fn("DrizzleTwoFactorRepository.enableTwoFactor")(function* ({
      before,
      timeStep,
      recoveryCodeHashes,
    }) {
      const row = yield* findRow(before.userId).pipe(
        Effect.flatMap(Effect.fromOption(() => TwoFactorSetupNotStartedError.make({}))),
      )

      yield* twoFactorFromRow(row).pipe(
        Effect.filterOrFail(
          ({ secret }) => secret === before.secret,
          () => TwoFactorSetupNotStartedError.make({}),
        ),
      )

      yield* db
        .update(twoFactorTable)
        .set({
          enabledAt: yield* DateTime.nowAsDate,
          lastTimeStep: timeStep,
          recoveryCodeHashes: [...recoveryCodeHashes],
        })
        .where(
          and(
            eq(twoFactorTable.userId, before.userId),
            eq(twoFactorTable.encryptedSecret, row.encryptedSecret),
            isNull(twoFactorTable.enabledAt),
          ),
        )
        .returning(returning)
        .pipe(
          Effect.orDie,
          Effect.filterOrFail(Array.isReadonlyArrayNonEmpty, () => TwoFactorSetupNotStartedError.make({})),
        )
    }),
    disableTwoFactor: Effect.fn("DrizzleTwoFactorRepository.disableTwoFactor")(function* ({ userId }) {
      yield* db.delete(twoFactorTable).where(eq(twoFactorTable.userId, userId)).pipe(Effect.orDie)
    }),
    takeTwoFactorTry: Effect.fn("DrizzleTwoFactorRepository.takeTwoFactorTry")(function* ({ userId, now }) {
      const triesReturnedBefore = now.pipe(
        DateTime.subtractDuration(TWO_FACTOR_TRIES_DURATION),
        DateTime.toDateUtc,
      )

      const triesReturned = lte(twoFactorTable.lastTryAt, triesReturnedBefore)

      yield* db
        .update(twoFactorTable)
        .set({
          triesLeft: sql`case when ${triesReturned} then ${TWO_FACTOR_TRIES} else ${twoFactorTable.triesLeft} end - 1`,
          lastTryAt: DateTime.toDateUtc(now),
        })
        .where(and(eq(twoFactorTable.userId, userId), or(gt(twoFactorTable.triesLeft, 0), triesReturned)))
        .returning(returning)
        .pipe(
          Effect.orDie,
          Effect.filterOrFail(Array.isReadonlyArrayNonEmpty, () =>
            TwoFactorTryLimitExceededError.make({ limit: TWO_FACTOR_TRIES }),
          ),
        )
    }),
    useAuthenticatorCode: Effect.fn("DrizzleTwoFactorRepository.useAuthenticatorCode")(function* ({
      userId,
      timeStep,
    }) {
      yield* db
        .update(twoFactorTable)
        .set({ lastTimeStep: timeStep, triesLeft: TWO_FACTOR_TRIES })
        .where(and(eq(twoFactorTable.userId, userId), lt(twoFactorTable.lastTimeStep, timeStep)))
        .returning(returning)
        .pipe(
          Effect.orDie,
          Effect.filterOrFail(Array.isReadonlyArrayNonEmpty, () => TwoFactorCodeInvalidError.make({})),
        )
    }),
    useRecoveryCode: Effect.fn("DrizzleTwoFactorRepository.useRecoveryCode")(function* ({
      userId,
      recoveryCodeHash,
    }) {
      const { recoveryCodeHashes } = twoFactorTable

      yield* db
        .update(twoFactorTable)
        .set({
          recoveryCodeHashes: sql`array_remove(${recoveryCodeHashes}, ${recoveryCodeHash})`,
          triesLeft: TWO_FACTOR_TRIES,
        })
        .where(and(eq(twoFactorTable.userId, userId), sql`${recoveryCodeHash} = any(${recoveryCodeHashes})`))
        .returning(returning)
        .pipe(
          Effect.orDie,
          Effect.filterOrFail(Array.isReadonlyArrayNonEmpty, () => TwoFactorCodeInvalidError.make({})),
        )
    }),
  })
})

export const DrizzleTwoFactorRepositoryLayerNoDeps = Layer.effect(TwoFactorRepository, make)

export const DrizzleTwoFactorRepositoryLayer = DrizzleTwoFactorRepositoryLayerNoDeps.pipe(
  Layer.provide([DbLayer, AesEncryptionServiceLayer]),
)
