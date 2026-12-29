import { Context, type Duration, Effect, Layer } from "effect"
import { Digest } from "effect/crypto"
import { RateLimiter } from "effect/persistence"
import { TooManyTriesError } from "./login-error.ts"

export type Tries = { readonly limit: number; readonly window: Duration.Input }

export class LoginTries extends Context.Service<LoginTries>()("@repo/auth-kit/login-tries/LoginTries", {
  make: Effect.gen(function* () {
    const rateLimiter = yield* RateLimiter.RateLimiter
    const digest = yield* Digest.Digest

    return {
      /** Counts for `subject`, which is stored as a hash. A database transaction that fails would give the try back. */
      take: Effect.fn("LoginTries.take")(function* (name: string, subject: string, tries: Tries) {
        const hash = yield* Effect.orDie(digest.digestHex(Digest.sha256, new TextEncoder().encode(subject)))

        yield* rateLimiter.consume({ ...tries, key: `login/${name}/${hash}` }).pipe(
          Effect.catchReason("RateLimiterError", "RateLimitExceeded", ({ retryAfter }) =>
            Effect.fail(TooManyTriesError.make({ retryAfter })),
          ),
          Effect.catchTag("RateLimiterError", Effect.die),
        )
      }),
    }
  }),
}) {}

export const LoginTriesLayerNoDeps = Layer.effect(LoginTries, LoginTries.make)

export const LoginTriesLayer = LoginTriesLayerNoDeps.pipe(Layer.provide(Digest.layerWebCrypto))
