import { assert, layer } from "@effect/vitest"
import { TwoFactorCodeRequiredHttpError } from "@repo/contract/two-factor-http-errors"
import { Effect, Fiber, Layer, Ref, Schema, String } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse, HttpServerRequest } from "effect/http"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { LoginDialog } from "../src/login/login-dialog.ts"
import { LoginHttpClientLayerNoDeps } from "../src/login/login-http-client.ts"
import { LoginPromptLayer } from "../src/login/login-prompt.ts"

const noContent = () => new Response(null, { status: 204 })

/** A server that wants a second code of everyone. `/api/two-factor` wants a recent login of ada's. */
const ServerFake = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const loggedIn = yield* Ref.make(false)

    const twoFactorCodeRequired = yield* Schema.encodeEffect(TwoFactorCodeRequiredHttpError)(
      TwoFactorCodeRequiredHttpError.make({}),
    )

    const answer = Effect.fnUntraced(function* (request: HttpServerRequest.HttpServerRequest) {
      const path = request.url

      if (path === "/api/login") {
        return noContent()
      }

      if (path === "/api/login/confirm") {
        const body = yield* request.text

        if (!String.includes("twoFactorCode")(body)) {
          return Response.json(twoFactorCodeRequired, { status: 422 })
        }

        yield* Ref.set(loggedIn, true)

        return noContent()
      }

      if (yield* Ref.get(loggedIn)) {
        return Response.json("the answer")
      }

      return Response.json(path === "/api/two-factor" ? { email: "ada@example.com" } : {}, { status: 401 })
    })

    return HttpClient.make((request) =>
      request.pipe(
        HttpServerRequest.fromClientRequest,
        answer,
        Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
        Effect.orDie,
      ),
    ).pipe(HttpClient.mapRequestInput(HttpClientRequest.prependUrl("http://app.test")))
  }),
)

const TestLayer = LoginHttpClientLayerNoDeps.pipe(
  Layer.provide(ServerFake),
  Layer.provideMerge(LoginPromptLayer),
  Layer.provideMerge(TestHost.layer()),
)

const dialog = (name: string) => HtmlLocator.role("dialog", { name })

const textbox = (name: string) => HtmlLocator.role("textbox", { name })

const sendRequest = (path: string) => HttpClient.get(path).pipe(Effect.flatMap((response) => response.json))

layer(TestLayer, { buildPerTest: true })("LoginDialog", (it) => {
  it.effect("holds refused requests until the person has logged in, and then sends them again", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(LoginDialog, {})
      const notes = yield* Effect.forkChild(sendRequest("/api/notes"))
      const tags = yield* Effect.forkChild(sendRequest("/api/tags"))
      yield* play.expect(dialog("Log in to continue")).toExist()

      yield* play.type(textbox("Email"), "ada@example.com")
      yield* play.click("Email me a code")
      yield* play.type(textbox("Code from the email"), "1234 5678")
      yield* play.click("Log in")
      yield* play.type(textbox("Code from your authenticator app, or a recovery code"), "123456")
      yield* play.click("Log in")

      const answers = yield* Fiber.joinAll([notes, tags])
      assert.deepStrictEqual(answers, ["the answer", "the answer"])
      yield* play.expect(dialog("Log in to continue")).toBeAbsent()
    }),
  )

  it.effect("asks for a recent login of the person who is logged in, and of no one else", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(LoginDialog, {})
      yield* Effect.forkChild(sendRequest("/api/two-factor"))

      yield* play.expect(dialog("Confirm that it's you")).toExist()
      yield* play.expect(textbox("Email")).toBeAbsent()
      yield* play.click("Email me a code")
      yield* play.expect(textbox("Code from the email")).toExist()
    }),
  )

  it.effect("answers with the refusal when the person cancels", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(LoginDialog, {})
      const refused = yield* Effect.forkChild(HttpClient.get("/api/notes"))
      yield* play.click("Cancel")

      const response = yield* Fiber.join(refused)
      assert.strictEqual(response.status, 401)
      yield* play.expect(dialog("Log in to continue")).toBeAbsent()
    }),
  )
})
