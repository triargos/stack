import { Context, type Effect, Schema } from "effect"

export type Email = { readonly to: string; readonly subject: string; readonly text: string }

export class EmailNotSentError extends Schema.TaggedError<
  EmailNotSentError,
  { readonly brand: unique symbol }
>()("EmailNotSentError", { cause: Schema.Defect() }) {}

export class EmailService extends Context.Service<
  EmailService,
  {
    sendEmail(email: Email): Effect.Effect<void, EmailNotSentError>
  }
>()("@repo/modules/email/application/email-service/EmailService") {}
