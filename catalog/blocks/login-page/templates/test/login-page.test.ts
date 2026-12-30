import { assert, describe, layer, test } from "@effect/vitest"
import { TwoFactorRequiredHttpError } from "@repo/contract/two-factor-login"
import { Context, Effect, Fiber, Layer, Schema, String } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse, HttpServerRequest } from "effect/http"
import { Router } from "effect/ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { LoginHttpClientLayerNoDeps } from "../src/login/login-http-client.ts"
import { getReturnPath, LoginPage } from "../src/login/login-page.ts"
import { AppRoute } from "../src/routes.ts"

const answer = Effect.fnUntraced(function* ({ url }: HttpServerRequest.HttpServerRequest) {
  if (url === "/api/login/email/confirm") {
    const twoFactorRequired = yield* Schema.encodeEffect(TwoFactorRequiredHttpError)(
      TwoFactorRequiredHttpError.make({}),
    )

    return Response.json(twoFactorRequired, { status: 403 })
  }

  return new Response(null, { status: String.startsWith(url, "/api/login/") ? 204 : 401 })
})

const ServerFake = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    request.pipe(
      HttpServerRequest.fromClientRequest,
      answer,
      Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
      Effect.orDie,
    ),
  ).pipe(HttpClient.mapRequestInput(HttpClientRequest.prependUrl("http://app.test"))),
)

const openBrowserAt = Effect.fn("openBrowserAt")(function* (url: string) {
  const history = Router.memoryHistory(url)

  const services = yield* LoginHttpClientLayerNoDeps.pipe(
    Layer.provide(ServerFake),
    Layer.provideMerge(Router.memory({ routes: AppRoute, history })),
    Layer.fresh,
    Layer.build,
  )

  return { history, services, client: Context.get(services, HttpClient.HttpClient) }
})

const logInButton = HtmlLocator.role("button", { name: "Log in" })

const textbox = (name: string) => HtmlLocator.role("textbox", { name })

layer(TestHost.layer())("the login page", (it) => {
  it.effect("is loaded when a request is refused, which then never answers", () =>
    Effect.gen(function* () {
      const { client, history } = yield* openBrowserAt("/security")
      const refused = yield* Effect.forkChild(client.get("/api/notes"), { startImmediately: true })
      yield* TestHost.settle

      assert.deepStrictEqual(history.loaded(), ["/login?returnTo=%2Fsecurity"])
      assert.isUndefined(refused.pollUnsafe())
      yield* Fiber.interrupt(refused)
    }),
  )

  it.effect("is not loaded again by a request of its own", () =>
    Effect.gen(function* () {
      const { client, history } = yield* openBrowserAt("/login")
      const { status } = yield* client.get("/api/notes")

      assert.strictEqual(status, 401)
      assert.isEmpty(history.loaded())
    }),
  )

  it.effect("loads the page the person came from once they have logged in", () =>
    Effect.gen(function* () {
      const { history, services } = yield* openBrowserAt("/login?returnTo=%2Fsecurity")

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(LoginPage, { returnTo: "/security" })
        yield* play.type(textbox("Email"), "ada@example.com")
        yield* play.click("Email me a code")
        yield* play.type(textbox("Code from the email"), "1234 5678")
        yield* play.click(logInButton)
        yield* play.type(textbox("Code from your authenticator app, or a recovery code"), "123456")
        yield* play.click(logInButton)
      }).pipe(Effect.provideContext(services))

      assert.deepStrictEqual(history.loaded(), ["/security"])
    }),
  )
})

describe("getReturnPath", () => {
  test.each(["//evil.test", "/.//evil.test", "/\\evil.test", "https://evil.test", "javascript:alert(1)"])(
    "keeps %s inside the app",
    (returnTo) => {
      const { origin } = new URL(getReturnPath(returnTo), "https://app.test")
      assert.strictEqual(origin, "https://app.test")
    },
  )
})
