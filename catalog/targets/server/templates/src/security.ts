import { Array, ByteSize, Effect } from "effect"
import {
  HttpEffect,
  HttpIncomingMessage,
  HttpMiddleware,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http"
import { NetAddress } from "effect/net"

const contentSecurityPolicy = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
]

const responseHeaders = {
  "content-security-policy": Array.join(contentSecurityPolicy, "; "),
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
}

const addResponseHeaders = HttpEffect.appendPreResponseHandler((_, response) =>
  Effect.succeed(
    response.pipe(
      HttpServerResponse.setHeaders({ "cache-control": "no-store", ...response.headers, ...responseHeaders }),
    ),
  ),
)

// A link from another site is a GET, and has to work. So a GET must not change anything.
const safeMethods: ReadonlyArray<string> = ["GET", "HEAD", "OPTIONS"]

/** Another app on a sister subdomain gets our cookies with its requests, as `SameSite` allows it. */
const isFromOtherSite = ({ headers, method }: HttpServerRequest.HttpServerRequest) =>
  !safeMethods.includes(method) && !["same-origin", "none"].includes(headers["sec-fetch-site"] ?? "none")

/** Anyone can send `x-forwarded-for`, and escape the login limits with a made-up address: only our proxy is believed. */
const isOwnProxy = (address: NetAddress.IpAddress) =>
  NetAddress.isLoopback(address) ||
  (NetAddress.isIpv4Address(address) ? NetAddress.isPrivate(address) : NetAddress.isUniqueLocal(address))

export const SecurityLayer = HttpRouter.middleware(
  (httpEffect) =>
    Effect.gen(function* () {
      yield* addResponseHeaders
      const request = yield* HttpServerRequest.HttpServerRequest

      return isFromOtherSite(request) ? HttpServerResponse.empty({ status: 403 }) : yield* httpEffect
    }).pipe(
      HttpMiddleware.xForwardedHeaders({ trustedProxies: isOwnProxy }),
      Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.fromInputUnsafe("1 MiB")),
    ),
  { global: true },
)
