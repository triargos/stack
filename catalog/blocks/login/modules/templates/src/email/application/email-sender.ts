import { Context, type Effect } from "effect"

export type Email = { readonly to: string; readonly subject: string; readonly text: string }

export class EmailSender extends Context.Service<
  EmailSender,
  {
    /** Returns once the mail server has taken the email. */
    sendEmail(email: Email): Effect.Effect<void>
  }
>()("@repo/modules/email/application/email-sender/EmailSender") {}
