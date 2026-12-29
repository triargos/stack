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

/**
 * Stops cross-site request forgery: a page on `blog.example.com` posts to `app.example.com`, and the browser adds the
 * app's cookies, because `SameSite` counts both as one site. Browsers say in `sec-fetch-site` who asks, and no page can
 * change that. Without the header it is no browser, such as a webhook, and has nobody's cookies.
 */
const isFromOtherSite = ({ headers, method }: HttpServerRequest.HttpServerRequest) =>
  !safeMethods.includes(method) && !["same-origin", "none"].includes(headers["sec-fetch-site"] ?? "none")

/**
 * Behind a proxy, every request comes from the proxy's address, and all people would share one login limit. The real
 * address is in `x-forwarded-for`, which anyone can send: believed from everyone, a new made-up address would escape the
 * limit each time. The proxy in front of the server reaches it over a private network; nobody on the internet does.
 */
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
