import { lte, type SQL, sql } from "drizzle-orm"
import { Array, Duration, Effect, Layer, Schedule } from "effect"
import { RateLimiter } from "effect/persistence"
import { Db, DbLayer } from "./db.ts"
import { rateLimitTable } from "./rate-limit-table.ts"

type FixedWindow = Parameters<RateLimiter.RateLimiterStore["Service"]["fixedWindow"]>[0]

type Taken = { readonly count: number; readonly timeToLive: number }

// The database's clock, so that every server agrees. Not `now()`, which stands still in a transaction.
const now = sql`statement_timestamp()`

const milliseconds = (amount: number) => sql`(${amount}::float8 * interval '1 millisecond')`

/** One statement, so that parallel takes count one after the other. */
const takeFromWindow = ({ key, tokens, refillRate }: FixedWindow, limit: number): SQL => {
  const fits = tokens <= limit
  const window = fits && tokens > 0 ? Duration.toMillis(refillRate) * limit : 0
  const total = sql`rate_limit.tokens + ${tokens}::float8`

  return sql`
    insert into rate_limit (key, tokens, admitted, expires_at)
    values (${key}, ${fits ? tokens : 0}::float8, ${fits}, ${now} + ${milliseconds(window)})
    on conflict (key) do update set (tokens, admitted, expires_at) = (
      select excluded.tokens, excluded.admitted, excluded.expires_at
      where rate_limit.expires_at <= ${now}
      union all
      select ${total}, true, rate_limit.expires_at
      where rate_limit.expires_at > ${now} and ${total} <= ${limit}::float8
      union all
      select rate_limit.tokens, false, rate_limit.expires_at
      where rate_limit.expires_at > ${now} and ${total} > ${limit}::float8
    )
    returning
      case when admitted then tokens else tokens + ${tokens}::float8 end as count,
      (extract(epoch from expires_at - ${now}) * 1000)::float8 as "timeToLive"
  `
}

const isMissing = Effect.die(
  new Error(
    'The Postgres store has fixed windows with `onExceeded: "fail"` only. RateLimiter.layerStoreRedis has the rest.',
  ),
)

const make = Effect.gen(function* () {
  const db = yield* Db

  yield* db
    .delete(rateLimitTable)
    .where(lte(rateLimitTable.expiresAt, now))
    .pipe(
      Effect.catch((error) => Effect.logWarning("Could not delete expired rate limits", error)),
      Effect.repeat(Schedule.spaced("5 minutes")),
      Effect.forkScoped,
    )

  const take = (statement: SQL) =>
    db.execute<Taken>(statement, "objects").pipe(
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
      const { count, timeToLive } = yield* options.limit === undefined
        ? isMissing
        : take(takeFromWindow(options, options.limit))

      return [count, timeToLive] as const
    }),
    tokenBucket: () => isMissing,
    adaptiveConsume: () => isMissing,
    adaptiveFeedback: () => isMissing,
  })
})

/** Count outside of a transaction: one that rolls back gives the try back. */
export const PostgresRateLimiterStoreLayerNoDeps = Layer.effect(RateLimiter.RateLimiterStore, make)

export const PostgresRateLimiterStoreLayer = PostgresRateLimiterStoreLayerNoDeps.pipe(Layer.provide(DbLayer))
