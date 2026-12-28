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

const safeMethods: ReadonlyArray<string> = ["GET", "HEAD", "OPTIONS"]

// `SameSite` cookies are sent from sibling subdomains too. Only browsers send this header, so webhooks pass.
const isFromOtherSite = ({ headers, method }: HttpServerRequest.HttpServerRequest) =>
  !safeMethods.includes(method) && !["same-origin", "none"].includes(headers["sec-fetch-site"] ?? "none")

const isOwnProxy = (address: NetAddress.IpAddress) =>
  NetAddress.isLoopback(address) ||
  (NetAddress.isIpv4Address(address) ? NetAddress.isPrivate(address) : NetAddress.isUniqueLocal(address))

export const Security = HttpRouter.middleware(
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
