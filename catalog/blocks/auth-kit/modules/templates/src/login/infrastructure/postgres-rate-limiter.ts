import { PostgresRateLimiterStoreLayer } from "@repo/db/postgres-rate-limiter-store"
import { Layer } from "effect"
import { RateLimiter } from "effect/persistence"

export const PostgresRateLimiterLayer = RateLimiter.layer.pipe(Layer.provide(PostgresRateLimiterStoreLayer))
