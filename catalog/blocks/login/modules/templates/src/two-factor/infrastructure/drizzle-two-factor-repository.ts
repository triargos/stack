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
import { Array, DateTime, Effect, Layer } from "effect"

type TwoFactorRow = typeof twoFactorTable.$inferSelect

const twoFactorFromRow = (row: TwoFactorRow) => {
  const fields = { userId: UserId.make(row.userId), secret: TwoFactorSecret.make(row.secret) }

  return row.enabledAt === null ? PendingTwoFactor.make(fields) : EnabledTwoFactor.make(fields)
}

const make = Effect.gen(function* () {
  const db = yield* Db
  const returning = { userId: twoFactorTable.userId }

  return TwoFactorRepository.of({
    findTwoFactorByUserId: Effect.fn("DrizzleTwoFactorRepository.findTwoFactorByUserId")(function* ({
      userId,
    }) {
      const rows = yield* db
        .select()
        .from(twoFactorTable)
        .where(eq(twoFactorTable.userId, userId))
        .pipe(Effect.orDie)

      return Array.head(Array.map(rows, twoFactorFromRow))
    }),
    savePendingTwoFactor: Effect.fn("DrizzleTwoFactorRepository.savePendingTwoFactor")(function* ({ after }) {
      yield* db
        .insert(twoFactorTable)
        .values({ userId: after.userId, secret: after.secret, triesLeft: TWO_FACTOR_TRIES })
        .onConflictDoUpdate({
          target: twoFactorTable.userId,
          set: { secret: after.secret },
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
            eq(twoFactorTable.secret, before.secret),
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
  Layer.provide(DbLayer),
)
