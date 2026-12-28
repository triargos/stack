import { Console, Layer } from "effect"
import { EmailSender } from "../application/email-sender.ts"

/** For development: prints each email, login codes included. */
export const ConsoleEmailSenderLayer = Layer.succeed(
  EmailSender,
  EmailSender.of({
    sendEmail: ({ to, subject, text }) => Console.log(`Email to ${to}: ${subject}\n\n${text}`),
  }),
)
