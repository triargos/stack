import { Context, type Effect, Schema } from "effect"

export type Email = { readonly to: string; readonly subject: string; readonly text: string }

export class EmailNotSentError extends Schema.TaggedError<
  EmailNotSentError,
  { readonly brand: unique symbol }
>()("EmailNotSentError", { cause: Schema.Defect() }) {}

/** The app's emails go out here. `apps/server/src/email.ts` says through what. */
export class EmailSender extends Context.Service<
  EmailSender,
  {
    /** Returns once the email is on its way. */
    sendEmail(email: Email): Effect.Effect<void, EmailNotSentError>
  }
>()("@repo/modules/email/application/email-sender/EmailSender") {}
