import { Context, Effect, Schema, String } from "effect"
import { SecureRandom } from "effect/crypto"
import { RateLimiter } from "effect/persistence"
import * as AuthMethod from "../src/auth-method.ts"
import { getClientNetwork } from "../src/client-network.ts"
import { EmailAddress } from "../src/login.ts"
import { CodeInvalidError } from "./code-invalid-error.ts"
import { LoginCode } from "./login-code.ts"

export class EmailNotSentError extends Schema.TaggedError<EmailNotSentError>()(
  "EmailNotSentError",
  {},
  { httpApiStatus: 503 },
) {}

export const EmailLogin = AuthMethod.make("Email", {
  start: { payload: Schema.Struct({ email: EmailAddress }), error: [EmailNotSentError] },
  confirm: { payload: Schema.Struct({ code: LoginCode }), error: [CodeInvalidError] },
})

export class EmailService extends Context.Service<
  EmailService,
  { sendCode(to: EmailAddress, code: LoginCode): Effect.Effect<void, EmailNotSentError> }
>()("@repo/auth-kit/examples/email-login/EmailService") {}

const EmailChallenge = Schema.Struct({ email: EmailAddress, code: LoginCode })

export const EmailLoginLayer = AuthMethod.layer(
  EmailLogin,
  EmailChallenge,
  Effect.gen(function* () {
    const emails = yield* EmailService
    const withRateLimit = yield* RateLimiter.makeWithRateLimiter
    const secureRandom = yield* SecureRandom.SecureRandom

    return {
      start: Effect.fnUntraced(function* ({ email }) {
        const network = yield* getClientNetwork
        const number = yield* secureRandom.intBetween(0, 99_999_999)
        const code = LoginCode.make(String.padStart(8, "0")(`${number}`))

        // The limit per network is checked first, so that one network cannot use up the limit of an address.
        yield* emails
          .sendCode(email, code)
          .pipe(
            withRateLimit({ key: `login-email/${email}`, limit: 20, window: "1 hour" }),
            withRateLimit({ key: `login-email-per-network/${network}/${email}`, limit: 5, window: "1 hour" }),
          )

        return { challenge: { email, code } }
      }),

      confirm: ({ code }, challenge) =>
        code === challenge.code
          ? Effect.succeed({ email: challenge.email })
          : Effect.fail(CodeInvalidError.make({})),
    } satisfies AuthMethod.Handlers<typeof EmailLogin, typeof EmailChallenge>
  }),
)
