import { Config, Console, Effect, Layer, Redacted, Schema } from "effect"
import { createTransport } from "nodemailer"
import { type Email, EmailSender } from "../application/email-sender.ts"

class EmailNotSentError extends Schema.TaggedError<EmailNotSentError, { readonly brand: unique symbol }>()(
  "EmailNotSentError",
  { cause: Schema.Defect() },
) {}

/** `EMAIL_URL` for development: emails go to the terminal. */
const consoleUrl = "console:"

const make = Effect.gen(function* () {
  const from = yield* Config.String("EMAIL_FROM")
  const url = yield* Effect.map(Config.Redacted("EMAIL_URL"), Redacted.value)

  if (url === consoleUrl) {
    return EmailSender.of({
      sendEmail: ({ to, subject, text }) => Console.log(`Email to ${to}: ${subject}\n\n${text}`),
    })
  }

  const transport = createTransport(url)

  return EmailSender.of({
    sendEmail: Effect.fn("NodemailerEmailSender.sendEmail")(function* (email: Email) {
      yield* Effect.tryPromise({
        try: () => transport.sendMail({ from, ...email }),
        catch: (cause) => EmailNotSentError.make({ cause }),
      }).pipe(Effect.orDie)
    }),
  })
})

/** Sends through any mail provider's SMTP: `EMAIL_URL=smtps://user:password@host`. */
export const NodemailerEmailSenderLayer = Layer.effect(EmailSender, make)
