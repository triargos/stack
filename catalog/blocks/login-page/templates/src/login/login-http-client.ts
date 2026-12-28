import { Effect, Layer, Schema } from "effect"
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http"
import { LoginPrompt, LoginPromptLayer } from "./login-prompt.ts"

/** `RecentLoginRequiredHttpError` says whose login it wants; the other 401 cannot know. */
const readEmail = (response: HttpClientResponse.HttpClientResponse) =>
  response.pipe(
    HttpClientResponse.schemaBodyJson(Schema.Struct({ email: Schema.String })),
    Effect.map(({ email }) => email),
    Effect.option,
  )

/**
 * Every 401 means: log in, then ask again. So the page asks the person to, sends the same request once more, and
 * whoever sent it only sees the answer to that. If they cancel, the 401 is the answer.
 */
export const LoginHttpClientLayerNoDeps = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient
    const loginPrompt = yield* LoginPrompt

    return HttpClient.transform(client, (send) => {
      const sendLoggedIn: typeof send = Effect.gen(function* () {
        const response = yield* send

        if (response.status !== 401) {
          return response
        }

        const email = yield* readEmail(response)
        const loggedIn = yield* loginPrompt.requestLogin(email)

        return loggedIn ? yield* sendLoggedIn : response
      })

      return sendLoggedIn
    })
  }),
)

export const LoginHttpClientLayer = LoginHttpClientLayerNoDeps.pipe(
  Layer.provide(FetchHttpClient.layer),
  Layer.provideMerge(LoginPromptLayer),
)
