import { ConsoleEmailSenderLayer } from "@repo/modules/console-email-sender"
import { ResendEmailSenderLayer } from "@repo/modules/resend-email-sender"
import { Config, Effect, Layer } from "effect"

const emailSenders = {
  console: ConsoleEmailSenderLayer,
  resend: ResendEmailSenderLayer,
}

export const Email = Config.Literals(["console", "resend"], "EMAIL_SENDER").pipe(
  Effect.map((name) => emailSenders[name]),
  Layer.unwrap,
)
