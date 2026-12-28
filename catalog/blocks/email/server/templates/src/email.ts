import { ConsoleEmailSenderLayer } from "@repo/modules/console-email-sender"
import { ResendEmailSenderLayer } from "@repo/modules/resend-email-sender"
import { Config, Effect, Layer } from "effect"

/** What can send the app's emails, by the name `EMAIL_SENDER` gives it. Another provider is one more layer. */
const emailSenders = {
  console: ConsoleEmailSenderLayer,
  resend: ResendEmailSenderLayer,
}

/** Only the chosen one is built, so only its settings are needed. */
export const Email = Config.Literals(["console", "resend"], "EMAIL_SENDER").pipe(
  Effect.map((name) => emailSenders[name]),
  Layer.unwrap,
)
