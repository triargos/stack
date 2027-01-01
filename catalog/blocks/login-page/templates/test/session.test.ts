import { assert, layer } from "@effect/vitest"
import { NotLoggedInError } from "@repo/auth-kit/login-error"
import { TwoFactorRequiredHttpError } from "@repo/contract/two-factor-login"
import { Context, Effect, Layer, Match, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse, HttpServerRequest } from "effect/http"
import { KeyValueStore } from "effect/persistence"
import { AtomRegistry } from "effect/reactivity"
import { Router } from "effect/ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { LoginHttpClientLayerNoDeps } from "../src/login/login-http-client.ts"
import { getSessionProps, Session } from "../src/login/session.ts"
import { AppRoute } from "../src/routes.ts"

const openBrowserAt = Effect.fn("openBrowserAt")(function* (
  url: string,
  answerSession: Effect.Effect<Response>,
  tabStorage: Layer.Layer<KeyValueStore.KeyValueStore> = KeyValueStore.layerMemory,
) {
  const history = Router.memoryHistory(url)

  const twoFactorRequired = yield* Schema.encodeEffect(TwoFactorRequiredHttpError)(
    TwoFactorRequiredHttpError.make({}),
  )

  const startedLogins: Array<unknown> = []

  const answer = Match.type<string>().pipe(
    Match.when("/api/session", () => answerSession),
    Match.whenOr("/api/login/email", "/api/login/two-factor/confirm", () =>
      Effect.sync(() => new Response(null, { status: 204 })),
    ),
    Match.when("/api/login/email/confirm", () =>
      Effect.sync(() => Response.json(twoFactorRequired, { status: 403 })),
    ),
    Match.orElse(() => refuse),
  )

  const server = HttpClient.make((clientRequest) =>
    Effect.gen(function* () {
      const request = HttpServerRequest.fromClientRequest(clientRequest)

      if (request.url === "/api/login/email") {
        const payload = yield* Effect.orDie(request.json)
        startedLogins.push(payload)
      }

      const response = yield* answer(request.url)

      return HttpClientResponse.fromWeb(clientRequest, response)
    }),
  ).pipe(HttpClient.mapRequestInput(HttpClientRequest.prependUrl("http://app.test")))

  const services = yield* LoginHttpClientLayerNoDeps.pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, server)),
    Layer.provideMerge(
      Layer.mergeAll(AtomRegistry.layer, tabStorage, Router.memory({ routes: AppRoute, history })),
    ),
    Layer.fresh,
    Layer.build,
  )

  const play = yield* HtmlPlay.make(Session, getSessionProps).pipe(Effect.provideContext(services))

  const { navigate } = Context.get(services, Router.Router)

  return { play, history, navigate, startedLogins, client: Context.get(services, HttpClient.HttpClient) }
})

const refuse = Schema.encodeEffect(NotLoggedInError)(NotLoggedInError.make({})).pipe(
  Effect.map((error) => Response.json(error, { status: 401 })),
  Effect.orDie,
)

const answerAda = Effect.sync(() => Response.json({ email: "ada@example.com", name: "Ada" }))

const heading = (name: string) => HtmlLocator.role("heading", { name })

const textbox = (name: string) => HtmlLocator.role("textbox", { name })

const logIn = Effect.fn("logIn")(function* (play: Effect.Success<ReturnType<typeof openBrowserAt>>["play"]) {
  const logInButton = HtmlLocator.role("button", { name: "Log in" })
  yield* play.type(textbox("Email"), "ada@example.com")
  yield* play.click("Email me a code")
  yield* play.type(textbox("Code from the email"), "1234 5678")
  yield* play.click(logInButton)
  yield* play.type(textbox("Code from your authenticator app, or a recovery code"), "123456")
  yield* play.click(logInButton)
})

layer(TestHost.layer())("Session", (it) => {
  it.effect("shows the login page at any URL, and loads that URL after the login", () =>
    Effect.gen(function* () {
      const { play, history } = yield* openBrowserAt("/security", refuse)
      yield* play.expect(heading("Log in")).toExist()
      yield* play.expect(heading("Security")).toBeAbsent()
      assert.isEmpty(history.loaded())

      yield* logIn(play)
      assert.deepStrictEqual(history.loaded(), ["/security"])
    }),
  )

  it.effect("loads the start page after a login at /login", () =>
    Effect.gen(function* () {
      const { play, history } = yield* openBrowserAt("/login", refuse)
      yield* logIn(play)
      assert.deepStrictEqual(history.loaded(), ["/"])
    }),
  )

  it.effect("emails a link back to the page where the login started", () =>
    Effect.gen(function* () {
      const { play, startedLogins } = yield* openBrowserAt("/security", refuse)
      yield* play.type(textbox("Email"), "ada@example.com")
      yield* play.click("Email me a code")
      yield* play.expect(textbox("Code from the email")).toExist()
      assert.deepStrictEqual(startedLogins, [{ email: "ada@example.com", redirectTo: "/security" }])
    }),
  )

  it.effect("loads the page of the link in the email after the login", () =>
    Effect.gen(function* () {
      const { play, history } = yield* openBrowserAt("/login?code=12345678&redirectTo=%2Fsecurity", refuse)
      yield* play.type(textbox("Code from your authenticator app, or a recovery code"), "123456")
      yield* play.click(HtmlLocator.role("button", { name: "Log in" }))
      assert.deepStrictEqual(history.loaded(), ["/security"])
    }),
  )

  // Anyone can send a link with a code of their own: it must not lead the user to another site.
  it.effect.each([
    { redirectTo: "//evil.example", loaded: "/evil.example" },
    { redirectTo: "//", loaded: "/" },
  ])("stays in the app for a link that leads to $redirectTo", ({ redirectTo, loaded }) =>
    Effect.gen(function* () {
      const search = new URLSearchParams({ code: "12345678", redirectTo })
      const { play, history } = yield* openBrowserAt(`/login?${search}`, refuse)
      yield* play.type(textbox("Code from your authenticator app, or a recovery code"), "123456")
      yield* play.click(HtmlLocator.role("button", { name: "Log in" }))
      assert.deepStrictEqual(history.loaded(), [loaded])
    }),
  )

  it.effect("takes the app away as soon as a request is refused", () =>
    Effect.gen(function* () {
      const { play, client } = yield* openBrowserAt("/no/such/page", answerAda)
      yield* play.expect(heading("Page not found")).toExist()

      yield* client.get("/api/notes")
      yield* play.expect(heading("Confirm that it's you")).toExist()
      yield* play.expect(heading("Page not found")).toBeAbsent()
      yield* play.expect(textbox("Email")).toHaveValue("ada@example.com")
    }),
  )

  it.effect.each(["Not now", "Log in as someone else"])("loads the page again after: %s", (name) =>
    Effect.gen(function* () {
      const { play, client, history } = yield* openBrowserAt("/no/such/page", answerAda)
      yield* client.get("/api/notes")
      yield* play.click(name)
      assert.deepStrictEqual(history.loaded(), ["/no/such/page"])
    }),
  )

  it.effect("loads the page that was open when the session ended, not the first one", () =>
    Effect.gen(function* () {
      const { play, client, history, navigate } = yield* openBrowserAt("/", answerAda)
      yield* navigate("/no/such/page")
      yield* play.expect(heading("Page not found")).toExist()
      yield* client.get("/api/notes")
      yield* play.click("Not now")
      assert.deepStrictEqual(history.loaded(), ["/no/such/page"])
    }),
  )

  it.effect("says why nobody was logged in when a provider sends the browser back", () =>
    Effect.gen(function* () {
      const { play, history } = yield* openBrowserAt("/login/github?error=access_denied", refuse)
      yield* play.expect(heading("Log in")).toExist()
      yield* play.expect(Locator.text("The login was cancelled, and nobody was logged in.")).toExist()
      assert.isEmpty(history.loaded())
    }),
  )

  it.effect("still knows the page where the login started after a provider sent the browser back", () =>
    Effect.gen(function* () {
      const remembered = KeyValueStore.layerMemory.pipe(
        Layer.tap((services) =>
          Context.get(services, KeyValueStore.KeyValueStore).set("login/redirectTo", "/security"),
        ),
        Layer.orDie,
      )

      const { play, history, startedLogins } = yield* openBrowserAt(
        "/login/github?error=access_denied",
        refuse,
        remembered,
      )

      yield* logIn(play)
      assert.deepStrictEqual(startedLogins, [{ email: "ada@example.com", redirectTo: "/security" }])
      assert.deepStrictEqual(history.loaded(), ["/security"])
    }),
  )
})
