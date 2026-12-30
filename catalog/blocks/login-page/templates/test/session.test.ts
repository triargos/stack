import { assert, layer } from "@effect/vitest"
import { NotLoggedInError } from "@repo/auth-kit/login-error"
import { TwoFactorRequiredHttpError } from "@repo/contract/two-factor-login"
import { Context, Effect, Layer, Ref, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse, HttpServerRequest } from "effect/http"
import { Router } from "effect/ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { LoginHttpClientLayerNoDeps } from "../src/login/login-http-client.ts"
import { Session } from "../src/login/session.ts"
import { AppRoute } from "../src/routes.ts"

const openBrowserAt = Effect.fn("openBrowserAt")(function* (
  url: string,
  answerSession: Effect.Effect<Response>,
) {
  const history = Router.memoryHistory(url)

  const twoFactorRequired = yield* Schema.encodeEffect(TwoFactorRequiredHttpError)(
    TwoFactorRequiredHttpError.make({}),
  )

  const answer = (path: string) => {
    switch (path) {
      case "/api/session":
        return answerSession
      case "/api/login/email":
      case "/api/login/two-factor/confirm":
        return Effect.sync(() => new Response(null, { status: 204 }))
      case "/api/login/email/confirm":
        return Effect.sync(() => Response.json(twoFactorRequired, { status: 403 }))
      default:
        return refuse
    }
  }

  const server = HttpClient.make((request) =>
    answer(HttpServerRequest.fromClientRequest(request).url).pipe(
      Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
    ),
  ).pipe(HttpClient.mapRequestInput(HttpClientRequest.prependUrl("http://app.test")))

  const services = yield* LoginHttpClientLayerNoDeps.pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, server)),
    Layer.provideMerge(Router.memory({ routes: AppRoute, history })),
    Layer.fresh,
    Layer.build,
  )

  const play = yield* HtmlPlay.make(Session, Router.props(AppRoute)).pipe(Effect.provideContext(services))

  return { play, history, client: Context.get(services, HttpClient.HttpClient) }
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

  it.effect("takes the app away as soon as a request is refused", () =>
    Effect.gen(function* () {
      const { play, client } = yield* openBrowserAt("/no/such/page", answerAda)
      yield* play.expect(heading("Page not found")).toExist()

      yield* client.get("/api/notes")
      yield* play.expect(heading("Log in")).toExist()
      yield* play.expect(heading("Page not found")).toBeAbsent()
    }),
  )

  it.effect("says when the server does not answer, and asks it again", () =>
    Effect.gen(function* () {
      const isDown = yield* Ref.make(true)

      const answerSession = Ref.getAndSet(isDown, false).pipe(
        Effect.flatMap((down) => (down ? Effect.sync(() => new Response(null, { status: 500 })) : answerAda)),
      )

      const { play } = yield* openBrowserAt("/no/such/page", answerSession)
      yield* play.expect(HtmlLocator.role("alert")).toExist()
      yield* play.click("Try again")
      yield* play.expect(heading("Page not found")).toExist()
    }),
  )
})
