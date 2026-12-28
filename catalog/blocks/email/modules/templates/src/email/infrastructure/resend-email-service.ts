import { Array, Config, Effect, Layer, Option, Request, RequestResolver, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { RateLimiter } from "effect/persistence"
import { type Email, EmailNotSentError, EmailService } from "../application/email-service.ts"

const BATCH_WINDOW = "50 millis"

const BATCH_SIZE = 100

const BatchAnswer = Schema.Struct({
  errors: Schema.Struct({ index: Schema.Int, message: Schema.String }).pipe(Schema.Array, Schema.optionalKey),
})

class SendEmail extends Request.TaggedClass("SendEmail")<
  { readonly email: Email },
  void,
  EmailNotSentError
> {}

const make = Effect.gen(function* () {
  const apiKey = yield* Config.Redacted("RESEND_API_KEY")
  const from = yield* Config.NonEmptyString("EMAIL_FROM")
  const secureRandom = yield* SecureRandom.SecureRandom
  const limiter = yield* RateLimiter.RateLimiter

  const httpClient = (yield* HttpClient.HttpClient).pipe(
    HttpClient.mapRequest(HttpClientRequest.bearerToken(apiKey)),
    HttpClient.withRateLimiter({
      limiter,
      key: "resend",
      limit: 8,
      window: "1 second",
      algorithm: "token-bucket",
      times: 3,
      failsWith: "HttpClientError",
    }),
    HttpClient.filterStatusOk,
    HttpClient.retryTransient({ times: 3 }),
  )

  const sendBatch = Effect.fn("ResendEmailService.sendBatch")(function* (emails: ReadonlyArray<Email>) {
    const idempotencyKey = yield* secureRandom.uuidV4()

    const request = HttpClientRequest.post("https://api.resend.com/emails/batch").pipe(
      HttpClientRequest.setHeaders({
        "idempotency-key": idempotencyKey,
        // One bad address does not hold back the rest of the batch.
        "x-batch-validation": "permissive",
      }),
      HttpClientRequest.bodyJsonUnsafe(Array.map(emails, (email) => ({ from, ...email }))),
    )

    const { errors = [] } = yield* httpClient
      .execute(request)
      .pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(BatchAnswer)))

    return errors
  }, Effect.timeout("30 seconds"))

  const resolver = RequestResolver.make<SendEmail>((entries) =>
    sendBatch(Array.map(entries, ({ request }) => request.email)).pipe(
      Effect.mapError((cause) => EmailNotSentError.make({ cause })),
      Effect.flatMap((errors) =>
        Effect.forEach(
          entries,
          (entry, index) =>
            Array.findFirst(errors, (error) => error.index === index).pipe(
              Option.match({
                onNone: () => Request.succeed(entry, undefined),
                onSome: (cause) => Request.fail(entry, EmailNotSentError.make({ cause })),
              }),
            ),
          { concurrency: 1, discard: true },
        ),
      ),
      // An entry that is never answered would hang its caller.
      Effect.catchCause((cause) =>
        Effect.forEach(entries, Request.failCause(cause), { concurrency: 1, discard: true }),
      ),
    ),
  ).pipe(RequestResolver.setDelay(BATCH_WINDOW), RequestResolver.batchN(BATCH_SIZE))

  return EmailService.of({
    sendEmail: Effect.fn("ResendEmailService.sendEmail")((email: Email) =>
      Effect.request(new SendEmail({ email }), resolver),
    ),
  })
})

export const ResendEmailServiceLayerNoDeps = Layer.effect(EmailService, make)

export const ResendEmailServiceLayer = ResendEmailServiceLayerNoDeps.pipe(
  Layer.provide([FetchHttpClient.layer, SecureRandom.layerWebCrypto, RateLimiter.layer]),
  Layer.provide(RateLimiter.layerStoreMemory),
)
