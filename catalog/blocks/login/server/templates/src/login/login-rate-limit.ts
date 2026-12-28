import { Context, Effect, Layer, Option, Result, Schema } from "effect"
import { HttpServerRequest } from "effect/http"
import { IpNetwork, NetAddress } from "effect/net"
import { RateLimiter } from "effect/persistence"

const LOGIN_RATE_LIMIT = 30

class LoginRateLimitExceededError extends Schema.TaggedError<
  LoginRateLimitExceededError,
  { readonly brand: unique symbol }
>()("LoginRateLimitExceededError", {}) {}

/** One person has a whole /64 of IPv6 addresses. */
const networkOf = (address: string) =>
  NetAddress.ipFromString(address).pipe(
    Result.flatMap((ip) => IpNetwork.fromAddress(ip, NetAddress.isIpv4Address(ip) ? 32 : 64)),
    Result.match({ onSuccess: IpNetwork.format, onFailure: () => address }),
  )

/** Each login sends an email to an address anyone can type: so many per network, whatever the addresses. */
export class LoginRateLimit extends Context.Service<LoginRateLimit>()(
  "{{stack:packageName}}/login/login-rate-limit/LoginRateLimit",
  {
    make: Effect.gen(function* () {
      const rateLimiter = yield* RateLimiter.RateLimiter

      return {
        requireLoginRate: Effect.gen(function* () {
          const { remoteAddress } = yield* HttpServerRequest.HttpServerRequest

          yield* rateLimiter
            .consume({
              key: `login:${Option.match(remoteAddress, { onNone: () => "unknown", onSome: networkOf })}`,
              limit: LOGIN_RATE_LIMIT,
              window: "15 minutes",
              onExceeded: "fail",
            })
            .pipe(
              Effect.catchReason("RateLimiterError", "RateLimitExceeded", () =>
                LoginRateLimitExceededError.make({}),
              ),
              Effect.catchTag("RateLimiterError", Effect.die),
            )
        }).pipe(Effect.withSpan("LoginRateLimit.requireLoginRate")),
      }
    }),
  },
) {}

export const LoginRateLimitLayerNoDeps = Layer.effect(LoginRateLimit, LoginRateLimit.make)

/** Counts in memory: with several servers, each counts its own. `RateLimiter.layerStoreRedis` counts for all. */
export const LoginRateLimitLayer = LoginRateLimitLayerNoDeps.pipe(
  Layer.provide(RateLimiter.layer),
  Layer.provide(RateLimiter.layerStoreMemory),
)
