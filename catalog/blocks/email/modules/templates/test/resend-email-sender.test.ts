import { assert, it } from "@effect/vitest"
import { Array, ConfigProvider, Context, Effect, Layer, Ref, Result, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, type HttpClientRequest, HttpClientResponse } from "effect/http"
import { EmailNotSentError, EmailSender } from "../src/email/application/email-sender.ts"
import { ResendEmailSenderLayerNoDeps } from "../src/email/infrastructure/resend-email-sender.ts"

const Settings = ConfigProvider.layer(
  ConfigProvider.fromUnknown({ RESEND_API_KEY: "re_test", EMAIL_FROM: "app@app.test" }),
)

/** Sends an email through a Resend that answers with `statuses`, one per request, and returns those requests. */
const sendThrough = Effect.fn("sendThrough")(function* (statuses: ReadonlyArray<number>) {
  const requests = yield* Ref.make(Array.empty<HttpClientRequest.HttpClientRequest>())

  const resend = HttpClient.make((request) =>
    Ref.getAndUpdate(requests, Array.append(request)).pipe(
      Effect.map((before) => new Response(null, { status: statuses[before.length] ?? 500 })),
      Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
    ),
  )

  const emails = yield* ResendEmailSenderLayerNoDeps.pipe(
    Layer.provide([Layer.succeed(HttpClient.HttpClient, resend), SecureRandom.layerWebCrypto, Settings]),
    Layer.build,
    Effect.map(Context.get(EmailSender)),
  )

  const result = yield* emails
    .sendEmail({ to: "ada@example.com", subject: "Hello", text: "Hello, Ada!" })
    .pipe(Effect.result)

  const headers = yield* Effect.map(
    Ref.get(requests),
    Array.map((request) => request.headers),
  )

  return { result, headers }
})

it.live("repeats a request that failed for the moment, as the same email", () =>
  Effect.gen(function* () {
    const { result, headers } = yield* sendThrough([503, 200])
    assert.isTrue(Result.isSuccess(result))
    const [first, second] = Array.map(headers, (header) => header["idempotency-key"])
    assert.isDefined(first)
    assert.strictEqual(first, second)
  }),
)

it.live("fails when Resend refuses the email", () =>
  Effect.gen(function* () {
    const { result, headers } = yield* sendThrough([422])
    assert.isTrue(Result.isFailure(result) && Schema.is(EmailNotSentError)(result.failure))
    assert.lengthOf(headers, 1)
  }),
)
