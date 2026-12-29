import { Context, Effect, Schema } from "effect"
import { RateLimiter } from "effect/persistence"
import * as AuthMethod from "../src/auth-method.ts"
import * as AuthPolicy from "../src/auth-policy.ts"
import { CurrentLogin, EmailAddress } from "../src/login.ts"
import { CodeInvalidError } from "./code-invalid-error.ts"
import { LoginCode, freshLoginCode } from "./login-code.ts"

/** A second factor that sends something: the page calls `start` once `SmsRequiredError` asks for it. */
export const SmsLogin = AuthMethod.make("Sms", {
  secondFactor: true,
  start: {},
  confirm: { payload: Schema.Struct({ code: LoginCode }), error: [CodeInvalidError] },
})

export class TextMessageService extends Context.Service<
  TextMessageService,
  {
    /** To the number that this person has registered. */
    sendCode(user: EmailAddress, code: LoginCode): Effect.Effect<void>
  }
>()("@repo/auth-kit/examples/sms-login/TextMessageService") {}

export const SmsLoginLayer = AuthMethod.layer(SmsLogin, {
  challenge: Schema.Struct({ email: EmailAddress, code: LoginCode }),

  start: Effect.fnUntraced(function* () {
    const { email } = yield* CurrentLogin
    const texts = yield* TextMessageService
    const withRateLimit = yield* RateLimiter.makeWithRateLimiter
    const code = yield* freshLoginCode

    yield* texts
      .sendCode(email, code)
      .pipe(withRateLimit({ key: `login-text/${email}`, limit: 5, window: "15 minutes" }))

    return { challenge: { email, code } }
  }),

  confirm: ({ code }, challenge) =>
    CurrentLogin.use(({ email }) =>
      code === challenge.code && email === challenge.email ? Effect.void : CodeInvalidError.make({}),
    ),
})

export class SmsRequiredError extends Schema.TaggedError<
  SmsRequiredError,
  { readonly brand: unique symbol }
>()("SmsRequiredError", {}, { httpApiStatus: 403 }) {}

export const SmsPolicy = AuthPolicy.make("Sms", { error: [SmsRequiredError] })

export const SmsPolicyLayer = AuthPolicy.layer(SmsPolicy, (login) =>
  login.has(SmsLogin) ? Effect.void : SmsRequiredError.make({}),
)
