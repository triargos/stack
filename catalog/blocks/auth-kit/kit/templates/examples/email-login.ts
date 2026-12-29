import { Context, Effect, Schema } from "effect"
import { RateLimiter } from "effect/persistence"
import * as AuthMethod from "../src/auth-method.ts"
import { EmailAddress } from "../src/login.ts"
import { CodeInvalidError } from "./code-invalid-error.ts"
import { LoginCode, freshLoginCode } from "./login-code.ts"

export class EmailNotSentError extends Schema.TaggedError<
  EmailNotSentError,
  { readonly brand: unique symbol }
>()("EmailNotSentError", {}, { httpApiStatus: 503 }) {}

export const EmailLogin = AuthMethod.make("Email", {
  start: { payload: Schema.Struct({ email: EmailAddress }), error: [EmailNotSentError] },
  confirm: { payload: Schema.Struct({ code: LoginCode }), error: [CodeInvalidError] },
})

export class EmailService extends Context.Service<
  EmailService,
  { sendCode(to: EmailAddress, code: LoginCode): Effect.Effect<void, EmailNotSentError> }
>()("@repo/auth-kit/examples/email-login/EmailService") {}

export const EmailLoginLayer = AuthMethod.layer(EmailLogin, {
  challenge: Schema.Struct({ email: EmailAddress, code: LoginCode }),

  start: Effect.fnUntraced(function* ({ email }) {
    const emails = yield* EmailService
    const withRateLimit = yield* RateLimiter.makeWithRateLimiter
    const code = yield* freshLoginCode

    yield* emails
      .sendCode(email, code)
      .pipe(withRateLimit({ key: `login-email/${email}`, limit: 5, window: "15 minutes" }))

    return { challenge: { email, code } }
  }),

  confirm: ({ code }, challenge) =>
    code === challenge.code
      ? Effect.succeed({ email: challenge.email })
      : Effect.fail(CodeInvalidError.make({})),
})
