import { Effect, Layer } from "effect"
import { AppEnvironment } from "../../app-environment/app-environment.ts"
import { ConsoleEmailServiceLayer } from "./console-email-service.ts"
import { ResendEmailServiceLayer } from "./resend-email-service.ts"

const layers = { development: ConsoleEmailServiceLayer, production: ResendEmailServiceLayer }

export const EmailServiceLayer = AppEnvironment.pipe(
  Effect.map((environment) => layers[environment]),
  Layer.unwrap,
)
