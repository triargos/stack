import { Console, Layer } from "effect"
import { EmailService } from "../application/email-service.ts"

export const ConsoleEmailServiceLayer = Layer.succeed(
  EmailService,
  EmailService.of({
    sendEmail: ({ to, subject, text }) => Console.log(`Email to ${to}: ${subject}\n\n${text}`),
  }),
)
