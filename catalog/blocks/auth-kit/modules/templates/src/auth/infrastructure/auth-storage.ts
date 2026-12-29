import { HashedRateLimiterStoreLayer } from "@repo/auth-kit/hashed-rate-limiter-store"
import { DbLayer } from "@repo/db/db"
import { PostgresRateLimiterStoreLayer } from "@repo/db/postgres-rate-limiter-store"
import { Layer } from "effect"
import { Persistence, RateLimiter } from "effect/persistence"
import { BetterAuthSessionStoreLayer } from "./better-auth-session-store.ts"

// For Redis: `Persistence.layerRedis`, and `RateLimiter.layerStoreRedis({})` below the hashing.
const PersistenceLayer = Persistence.layerSql.pipe(Layer.provide(DbLayer))

const RateLimiterLayer = RateLimiter.layer.pipe(
  Layer.provide(HashedRateLimiterStoreLayer),
  Layer.provide(PostgresRateLimiterStoreLayer),
)

/** Where logins that have started, counted tries, and sessions are kept. */
export const AuthStorageLayer = Layer.mergeAll(
  PersistenceLayer,
  RateLimiterLayer,
  BetterAuthSessionStoreLayer,
)
