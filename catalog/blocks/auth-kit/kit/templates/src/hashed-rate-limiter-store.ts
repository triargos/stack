import { Effect, Layer } from "effect"
import { Digest } from "effect/crypto"
import { RateLimiter } from "effect/persistence"

/** Wraps any store, so that an email address in a key does not end up in it. */
export const HashedRateLimiterStoreLayer = Layer.effect(
  RateLimiter.RateLimiterStore,
  Effect.gen(function* () {
    const store = yield* RateLimiter.RateLimiterStore
    const digest = yield* Digest.Digest
    const hash = (key: string) => Effect.orDie(digest.digestHex(Digest.sha256, new TextEncoder().encode(key)))

    return {
      fixedWindow: (options) =>
        Effect.flatMap(hash(options.key), (key) => store.fixedWindow({ ...options, key })),
      tokenBucket: (options) =>
        Effect.flatMap(hash(options.key), (key) => store.tokenBucket({ ...options, key })),
      adaptiveConsume: (options) =>
        Effect.flatMap(hash(options.key), (key) => store.adaptiveConsume({ ...options, key })),
      adaptiveFeedback: (options) =>
        Effect.flatMap(hash(options.key), (key) => store.adaptiveFeedback({ ...options, key })),
    }
  }),
).pipe(Layer.provide(Digest.layerWebCrypto))
