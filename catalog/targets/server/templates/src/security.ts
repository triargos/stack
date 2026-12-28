import { Array, ByteSize, Config, Effect, Schema } from "effect"
import {
  HttpEffect,
  HttpIncomingMessage,
  HttpMiddleware,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http"
import { IpNetwork } from "effect/net"

/** The one inline style the page has: effect/ui hides with it what it announces to screen readers. */
const announcerStyle = "'sha256-gzr7iuo+1OKHKARuhRbRXVsm9Vo1sd5L4gOzCBRZhNU='"

const responseHeaders = {
  // The page runs and loads only what the app itself serves. A page that needs more names it here.
  "content-security-policy": `default-src 'self'; style-src 'self' 'unsafe-hashes' ${announcerStyle}; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
}

/** What says nothing about caching is not cached: an answer of the API is for one person. */
const addResponseHeaders = HttpEffect.appendPreResponseHandler((_, response) =>
  Effect.succeed(
    response.pipe(
      HttpServerResponse.setHeaders({ "cache-control": "no-store", ...response.headers, ...responseHeaders }),
    ),
  ),
)

const safeMethods: ReadonlyArray<string> = ["GET", "HEAD", "OPTIONS"]

const ownSites: ReadonlyArray<string> = ["same-origin", "none"]

/**
 * Whether another site's page sent it, a sibling subdomain included: `SameSite` cookies do not stop those. Browsers say
 * so in `Sec-Fetch-Site`, old ones only in `Origin`. What sends neither is no browser, so it has nobody's cookies.
 */
const isFromOtherSite = ({ headers, method }: HttpServerRequest.HttpServerRequest) => {
  const site = headers["sec-fetch-site"]
  const { origin, host } = headers

  if (safeMethods.includes(method)) {
    return false
  }

  if (site !== undefined) {
    return !ownSites.includes(site)
  }

  return origin !== undefined && !(URL.canParse(origin) && new URL(origin).host === host)
}

/** One server in front of another reaches it from one of these; nobody on the internet does. */
const privateNetworks = [
  "127.0.0.0/8",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "::1/128",
  "fc00::/7",
]

const bodyLimit = ByteSize.fromInputUnsafe("1 MiB")

/** Guards every route, the web app's pages included. */
export const Security = HttpRouter.middleware(
  Effect.gen(function* () {
    // The proxies whose `X-Forwarded-For` tells who the client is.
    const trustedProxies = yield* Config.Array(Schema.String, "TRUSTED_PROXIES").pipe(
      Config.withDefault(privateNetworks),
      Config.map(Array.map((network) => IpNetwork.fromStringUnsafe(network))),
    )

    const withClientAddress = HttpMiddleware.xForwardedHeaders({ trustedProxies })

    return (httpEffect) =>
      Effect.gen(function* () {
        yield* addResponseHeaders
        const request = yield* HttpServerRequest.HttpServerRequest

        return isFromOtherSite(request)
          ? HttpServerResponse.text("This request came from another site.", { status: 403 })
          : yield* httpEffect
      }).pipe(withClientAddress, Effect.provideService(HttpIncomingMessage.MaxBodySize, bodyLimit))
  }),
  { global: true },
)
