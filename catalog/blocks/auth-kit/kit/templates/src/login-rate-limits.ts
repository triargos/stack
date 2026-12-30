import { Duration, Effect } from "effect"
import { RateLimiter } from "effect/persistence"
import { getClientNetwork } from "./client-network.ts"
import type { EmailAddress } from "./login.ts"
import { RateLimitExceededError } from "./login-error.ts"

export const loginRateLimits = Effect.map(RateLimiter.RateLimiter, (rateLimiter) => ({
  limitStarts: Effect.flatMap(getClientNetwork, (network) =>
    rateLimiter.consume({ key: `login/start/${network}`, limit: 300, window: "15 minutes" }),
  ),

  limitSecondFactor: (method: string, email: EmailAddress) =>
    rateLimiter.consume({ key: `login/${method}/${email}`, limit: 20, window: "1 day" }),
}))

const formatWait = (retryAfter: Duration.Duration) => {
  const minutes = Math.ceil(Duration.toMinutes(retryAfter))

  return new Intl.DurationFormat("en", { style: "long" }).format({
    hours: Math.floor(minutes / 60),
    minutes: minutes % 60,
  })
}

export const catchRateLimitExceeded = <A, E, R>(
  effect: Effect.Effect<A, E | RateLimiter.RateLimiterError, R>,
) =>
  Effect.catchReason(
    effect,
    "RateLimiterError",
    "RateLimitExceeded",
    ({ retryAfter }) => {
      const wait = formatWait(retryAfter)
      const message = `There were too many attempts, and logging in is paused. Please try again in ${wait}.`

      return Effect.fail(RateLimitExceededError.make({ message, retryAfter }))
    },
    Effect.die,
  )
