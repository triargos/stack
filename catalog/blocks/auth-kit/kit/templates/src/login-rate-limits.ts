import { Effect } from "effect"
import { RateLimiter } from "effect/persistence"
import { getClientNetwork } from "./client-network.ts"
import type { EmailAddress } from "./login.ts"
import { RateLimitExceededError } from "./login-error.ts"

export const loginRateLimits = Effect.map(RateLimiter.RateLimiter, (rateLimiter) => ({
  /** An office can be one network. */
  limitStarts: Effect.flatMap(getClientNetwork, (network) =>
    rateLimiter.consume({ key: `login/start/${network}`, limit: 300, window: "15 minutes" }),
  ),

  /** Right codes count too. */
  limitSecondFactor: (method: string, email: EmailAddress) =>
    rateLimiter.consume({ key: `login/${method}/${email}`, limit: 20, window: "1 day" }),
}))

/** Tells the browser when a limit is reached. A limiter that does not work is a defect. */
export const catchRateLimitExceeded = <A, E, R>(
  effect: Effect.Effect<A, E | RateLimiter.RateLimiterError, R>,
) =>
  Effect.catchReason(
    effect,
    "RateLimiterError",
    "RateLimitExceeded",
    ({ retryAfter }) => Effect.fail(RateLimitExceededError.make({ retryAfter })),
    Effect.die,
  )
