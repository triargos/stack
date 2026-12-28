import { Config, Effect, Layer } from "effect"
import { SecureRandom } from "effect/crypto"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { type Email, EmailNotSentError, EmailSender } from "../application/email-sender.ts"

const make = Effect.gen(function* () {
  const apiKey = yield* Config.Redacted("RESEND_API_KEY")
  const from = yield* Config.NonEmptyString("EMAIL_FROM")
  const secureRandom = yield* SecureRandom.SecureRandom

  const httpClient = (yield* HttpClient.HttpClient).pipe(
    HttpClient.mapRequest(HttpClientRequest.bearerToken(apiKey)),
    HttpClient.filterStatusOk,
    HttpClient.retryTransient({ times: 2 }),
  )

  return EmailSender.of({
    sendEmail: Effect.fn("ResendEmailSender.sendEmail")(
      function* ({ to, subject, text }: Email) {
        // Resend sends one email per key, however often a retry repeats the request.
        const idempotencyKey = yield* secureRandom.uuidV4()

        const request = HttpClientRequest.post("https://api.resend.com/emails").pipe(
          HttpClientRequest.setHeader("idempotency-key", idempotencyKey),
          HttpClientRequest.bodyJsonUnsafe({ from, to, subject, text }),
        )

        yield* httpClient.execute(request)
      },
      Effect.scoped,
      Effect.timeout("10 seconds"),
      Effect.mapError((cause) => EmailNotSentError.make({ cause })),
    ),
  })
})

export const ResendEmailSenderLayerNoDeps = Layer.effect(EmailSender, make)

/** Sends through https://resend.com. */
export const ResendEmailSenderLayer = ResendEmailSenderLayerNoDeps.pipe(
  Layer.provide([FetchHttpClient.layer, SecureRandom.layerWebCrypto]),
)
