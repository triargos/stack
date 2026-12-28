import { assert, it } from "@effect/vitest"
import { Array, ConfigProvider, Context, Effect, Layer, Ref, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientResponse } from "effect/http"
import { RateLimiter } from "effect/persistence"
import { EmailNotSentError, EmailService } from "../src/email/application/email-service.ts"
import { ResendEmailServiceLayerNoDeps } from "../src/email/infrastructure/resend-email-service.ts"

const Settings = ConfigProvider.layer(
  ConfigProvider.fromUnknown({ RESEND_API_KEY: "re_test", EMAIL_FROM: "app@app.test" }),
)

const sent = () => Response.json({ data: [] })

const refuseSecond = () => Response.json({ data: [], errors: [{ index: 1, message: "Invalid `to`" }] })

/** Sends `count` emails at once, through a Resend that gives `answers` in turn. */
const sendThrough = Effect.fn("sendThrough")(function* (
  count: number,
  answers: ReadonlyArray<() => Response>,
) {
  const keys = yield* Ref.make(Array.empty<string>())

  const resend = HttpClient.make((request) =>
    Ref.getAndUpdate(keys, Array.append(request.headers["idempotency-key"] ?? "")).pipe(
      Effect.map((before) => HttpClientResponse.fromWeb(request, (answers[before.length] ?? sent)())),
    ),
  )

  const emails = yield* ResendEmailServiceLayerNoDeps.pipe(
    Layer.provide([
      Layer.succeed(HttpClient.HttpClient, resend),
      SecureRandom.layerWebCrypto,
      RateLimiter.layer.pipe(Layer.provide(RateLimiter.layerStoreMemory)),
      Settings,
    ]),
    Layer.build,
    Effect.map(Context.get(EmailService)),
  )

  const results = yield* Effect.forEach(
    Array.range(1, count),
    (number) =>
      Effect.result(emails.sendEmail({ to: `${number}@example.com`, subject: "Hello", text: "Hello!" })),
    { concurrency: count },
  )

  const requestKeys = yield* Ref.get(keys)

  return { failures: Array.getFailures(results), requestKeys, sentCount: Array.getSuccesses(results).length }
})

it.live("sends what is asked for at once in batches of a hundred", () =>
  Effect.gen(function* () {
    const { requestKeys, sentCount } = yield* sendThrough(150, [])
    assert.lengthOf(requestKeys, 2)
    assert.strictEqual(sentCount, 150)
  }),
)

it.live("fails only the emails that Resend refuses", () =>
  Effect.gen(function* () {
    const { failures, sentCount } = yield* sendThrough(3, [refuseSecond])
    assert.strictEqual(sentCount, 2)
    assert.lengthOf(failures, 1)
    assert.isTrue(Array.every(failures, Schema.is(EmailNotSentError)))
  }),
)

it.live("repeats a request that failed for the moment, as the same batch", () =>
  Effect.gen(function* () {
    const { requestKeys, sentCount } = yield* sendThrough(2, [() => new Response(null, { status: 503 })])
    const [first, second] = requestKeys
    assert.isNotEmpty(first)
    assert.strictEqual(first, second)
    assert.strictEqual(sentCount, 2)
  }),
)

it.live("fails every email of a batch that Resend does not take", () =>
  Effect.gen(function* () {
    const { failures, requestKeys } = yield* sendThrough(2, [() => new Response(null, { status: 401 })])
    assert.lengthOf(failures, 2)
    assert.lengthOf(requestKeys, 1)
  }),
)
