import { sql } from "drizzle-orm"
import { Array, Duration, Effect, Layer, Schedule } from "effect"
import { RateLimiter } from "effect/persistence"
import { Db, DbLayer } from "./db.ts"
import { rateLimitTable } from "./rate-limit-table.ts"

// The database's clock, so that every server agrees. Not `now()`, which stands still in a transaction.
const now = sql`statement_timestamp()`

const { key, count, expiresAt } = rateLimitTable

const isOver = sql`${expiresAt} <= ${now}`

const unsupported = Effect.die(
  new Error(
    'The Postgres store counts one at a time in fixed windows with `onExceeded: "fail"`. RateLimiter.layerStoreRedis has the rest.',
  ),
)

const make = Effect.gen(function* () {
  const db = yield* Db

  yield* db
    .delete(rateLimitTable)
    .where(isOver)
    .pipe(
      Effect.catch((error) => Effect.logWarning("Could not delete expired rate limits", error)),
      Effect.repeat(Schedule.spaced("5 minutes")),
      Effect.forkScoped,
    )

  /** One statement, so that parallel calls count one after the other. */
  const countOne = (limitKey: string, windowMillis: number) =>
    db
      .insert(rateLimitTable)
      .values({
        key: limitKey,
        count: 1,
        expiresAt: sql`${now} + ${windowMillis}::float8 * interval '1 millisecond'`,
      })
      .onConflictDoUpdate({
        target: key,
        set: {
          count: sql`case when ${isOver} then 1 else ${count} + 1 end`,
          expiresAt: sql`case when ${isOver} then excluded.expires_at else ${expiresAt} end`,
        },
      })
      .returning({
        count,
        timeToLive: sql<number>`(extract(epoch from ${expiresAt} - ${now}) * 1000)::float8`,
      })
      .pipe(
        Effect.mapError((cause) =>
          RateLimiter.RateLimiterError.make({
            reason: RateLimiter.RateLimitStoreError.make({ message: "Could not write to rate_limit", cause }),
          }),
        ),
        // An upsert without a `where` always returns its row.
        Effect.flatMap((rows) => Array.head(rows).pipe(Effect.fromOption, Effect.orDie)),
      )

  return RateLimiter.RateLimiterStore.of({
    fixedWindow: Effect.fn("PostgresRateLimiterStore.fixedWindow")(function* (options) {
      const { limit, tokens, refillRate } = options

      if (limit === undefined || tokens !== 1) {
        return yield* unsupported
      }

      const row = yield* countOne(options.key, Duration.toMillis(refillRate) * limit)

      return [row.count, row.timeToLive] as const
    }),
    tokenBucket: () => unsupported,
    adaptiveConsume: () => unsupported,
    adaptiveFeedback: () => unsupported,
  })
})

/** Count outside of a transaction: one that rolls back gives the try back. */
export const PostgresRateLimiterStoreLayerNoDeps = Layer.effect(RateLimiter.RateLimiterStore, make)

export const PostgresRateLimiterStoreLayer = PostgresRateLimiterStoreLayerNoDeps.pipe(Layer.provide(DbLayer))
