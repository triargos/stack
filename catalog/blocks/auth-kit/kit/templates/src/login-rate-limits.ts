import { Effect, Result } from "effect"
import { HttpServerRequest } from "effect/http"
import { IpNetwork, NetAddress } from "effect/net"
import { RateLimiter } from "effect/persistence"
import type { EmailAddress } from "./login.ts"
import { RateLimitExceededError } from "./login-error.ts"

/** One person has a whole /64 of IPv6 addresses, so those share a limit. */
const getClientNetwork = Effect.map(HttpServerRequest.HttpServerRequest, ({ remoteAddress }) =>
  Result.fromOption(remoteAddress, () => "unknown").pipe(
    Result.flatMap(NetAddress.ipFromString),
    Result.flatMap((ip) => IpNetwork.fromAddress(ip, NetAddress.isIpv4Address(ip) ? 32 : 64)),
    Result.match({ onSuccess: IpNetwork.format, onFailure: () => "unknown" }),
  ),
)

export const loginRateLimits = Effect.map(RateLimiter.RateLimiter, (rateLimiter) => ({
  limitStarts: Effect.flatMap(getClientNetwork, (network) =>
    rateLimiter.consume({ key: `login/start/${network}`, limit: 30, window: "15 minutes" }),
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
