import { NodeHttpServer } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Effect, Layer, Option, String } from "effect"
import {
  HttpBody,
  HttpClient,
  HttpClientRequest,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http"
import { Security } from "../src/security.ts"

const clientAddress = HttpServerRequest.HttpServerRequest.use(({ remoteAddress }) =>
  Effect.succeed(
    remoteAddress.pipe(
      Option.getOrElse(() => "unknown"),
      HttpServerResponse.text,
    ),
  ),
)

const readBody = HttpServerRequest.HttpServerRequest.use(({ text }) => text).pipe(
  Effect.as(HttpServerResponse.text("read")),
  Effect.orElseSucceed(() => HttpServerResponse.empty({ status: 413 })),
)

const Routes = Layer.mergeAll(
  Security,
  HttpRouter.add("GET", "/address", clientAddress),
  HttpRouter.add("POST", "/body", readBody),
)

const TestLayer = HttpRouter.serve(Routes, { disableLogger: true, disableListenLog: true }).pipe(
  Layer.provideMerge(NodeHttpServer.layerTest),
)

const post = (headers: Record<string, string>, text = "") =>
  HttpClientRequest.post("/body", { headers, body: HttpBody.text(text) }).pipe(
    HttpClient.execute,
    Effect.map(({ status }) => status),
  )

layer(TestLayer)("Security", (it) => {
  it.effect("refuses what a page of another site sends, a sibling subdomain included", () =>
    Effect.gen(function* () {
      const refused = yield* Effect.forEach(
        [
          { "sec-fetch-site": "cross-site" },
          { "sec-fetch-site": "same-site" },
          { origin: "https://evil.example" },
          { origin: "null" },
        ],
        (headers) => post(headers),
        { concurrency: 1 },
      )

      assert.deepStrictEqual(refused, [403, 403, 403, 403])
      const fromApp = yield* post({ "sec-fetch-site": "same-origin" })
      const fromNoBrowser = yield* post({})
      assert.deepStrictEqual([fromApp, fromNoBrowser], [200, 200])
    }),
  )

  it.effect("sends its headers with every answer, that of an unknown path too", () =>
    Effect.forEach(
      ["/address", "/no/such/path"],
      (path) =>
        Effect.map(HttpClient.get(path), ({ headers }) => {
          assert.include(headers["content-security-policy"], "frame-ancestors 'none'")
          assert.strictEqual(headers["cache-control"], "no-store")
        }),
      { concurrency: 1 },
    ),
  )

  it.effect("takes the client's address from the proxy in front, not from the client", () =>
    Effect.gen(function* () {
      const headers = { "x-forwarded-for": "6.6.6.6, 198.51.100.7" }
      const response = yield* HttpClient.get("/address", { headers })
      const address = yield* response.text
      assert.strictEqual(address, "198.51.100.7")
    }),
  )

  it.effect("reads no body over 1 MiB", () =>
    Effect.gen(function* () {
      const status = yield* post({}, String.repeat("x", 2 ** 20 + 1))
      assert.strictEqual(status, 413)
    }),
  )
})
