import { assert, layer, type Vitest } from "@effect/vitest"
import { eq, sql } from "drizzle-orm"
import { Array, Cause, Duration, Effect, Layer, Schedule } from "effect"
import { SecureRandom } from "effect/crypto"
import { RateLimiter } from "effect/persistence"
import { Db, DbLayer } from "../src/db.ts"
import { PostgresRateLimiterStoreLayerNoDeps } from "../src/postgres-rate-limiter-store.ts"
import { rateLimitTable } from "../src/rate-limit-table.ts"

const freshKey = SecureRandom.SecureRandom.use((secureRandom) => secureRandom.uuidV7())

const limit = 5

const openWindow = Effect.fn("openWindow")(function* (window: Duration.Input) {
  const store = yield* RateLimiter.RateLimiterStore
  const key = yield* freshKey
  const refillRate = Duration.divideUnsafe(Duration.fromInputUnsafe(window), limit)

  return { take: store.fixedWindow({ key, tokens: 1, limit, refillRate }) }
})

const isAdmitted = ([count]: readonly [count: number, timeToLive: number]) => count <= limit

const countsOf = (taken: ReadonlyArray<readonly [count: number, timeToLive: number]>) =>
  Array.map(Array.filter(taken, isAdmitted), ([count]) => count)

type Services = RateLimiter.RateLimiterStore | SecureRandom.SecureRandom

/** What both stores do, so that Effect's own says what is right. */
const testWindow = (it: Vitest.MethodsNonLive<Services>) => {
  it.effect("starts again from nothing once the window is over, which a refused take does not extend", () =>
    Effect.gen(function* () {
      const { take } = yield* openWindow("200 millis")

      const counts = yield* Effect.replicateEffect(take, 5)
      yield* Effect.sleep("20 millis")
      const [refused, left] = yield* take
      yield* Effect.sleep(left + 10)
      const [count] = yield* take

      assert.deepStrictEqual(countsOf(counts), [1, 2, 3, 4, 5])
      assert.isAbove(refused, limit)
      assert.isAtMost(left, 180)
      assert.strictEqual(count, 1)
    }),
  )
}

const realClock = { excludeTestServices: true }

const MemoryLayer = Layer.merge(RateLimiter.layerStoreMemory, SecureRandom.layerWebCrypto)

layer(MemoryLayer, realClock)("Effect's store in memory", testWindow)

const PostgresLayer = Layer.merge(PostgresRateLimiterStoreLayerNoDeps, SecureRandom.layerWebCrypto).pipe(
  Layer.provideMerge(DbLayer),
)

layer(PostgresLayer, realClock)("the Postgres store", (it) => {
  testWindow(it)

  it.effect("lets exactly the limit through when 100 take at once", () =>
    Effect.gen(function* () {
      const { take } = yield* openWindow("1 minute")
      const taken = yield* Effect.replicateEffect(take, 100, { concurrency: 100 })
      assert.sameMembers(countsOf(taken), [1, 2, 3, 4, 5])
    }),
  )

  it.effect("lets exactly the limit through again when a window ends under load", () =>
    Effect.gen(function* () {
      const { take } = yield* openWindow("1 second")
      const [first] = yield* Effect.replicateEffect(take, limit)
      const [, timeToLive] = yield* Effect.fromNullishOr(first)

      // One take every half millisecond, from 50 milliseconds before the window ends until 50 after.
      const taken = yield* Effect.forEach(
        Array.range(-100, 100),
        (step) => take.pipe(Effect.delay(timeToLive + step / 2)),
        { concurrency: 201 },
      )

      assert.sameMembers(countsOf(taken), [1, 2, 3, 4, 5])
    }),
  )

  it.effect("dies on the limits it does not have", () =>
    Effect.gen(function* () {
      const store = yield* RateLimiter.RateLimiterStore
      const key = yield* freshKey

      const cause = yield* store
        .fixedWindow({ key, tokens: 1, refillRate: Duration.seconds(1), limit: undefined })
        .pipe(Effect.sandbox, Effect.flip)

      assert.include(Cause.pretty(cause), "layerStoreRedis")
    }),
  )

  it.effect("deletes expired rows, and only those", () =>
    Effect.gen(function* () {
      const db = yield* Db
      const expired = yield* freshKey
      const later = yield* freshKey

      yield* db.insert(rateLimitTable).values([
        { key: expired, count: 1, expiresAt: sql`now() - interval '1 second'` },
        { key: later, count: 1, expiresAt: sql`now() + interval '1 hour'` },
      ])

      const isDeleted = db
        .$count(rateLimitTable, eq(rateLimitTable.key, expired))
        .pipe(
          Effect.repeat({ until: (count) => count === 0, schedule: Schedule.spaced("10 millis") }),
          Effect.timeout("3 seconds"),
        )

      yield* PostgresRateLimiterStoreLayerNoDeps.pipe(Layer.fresh, Layer.launch, Effect.raceFirst(isDeleted))

      const kept = yield* db.$count(rateLimitTable, eq(rateLimitTable.key, later))
      assert.strictEqual(kept, 1)
    }),
  )
})
