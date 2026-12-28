import { Config, Effect, Layer } from "effect"
import { ConsoleEmailSenderLayer } from "./console-email-sender.ts"
import { ResendEmailSenderLayer } from "./resend-email-sender.ts"

const emailSenders = {
  console: ConsoleEmailSenderLayer,
  resend: ResendEmailSenderLayer,
}

export const EmailSenderLayerConfig = Config.Literals(["console", "resend"], "EMAIL_SENDER").pipe(
  Effect.map((name) => emailSenders[name]),
  Layer.unwrap,
)
