import * as AuthMethod from "@repo/auth-kit/auth-method"
import { getClientNetwork } from "@repo/auth-kit/client-network"
import { EmailAddress } from "@repo/auth-kit/login"
import {
  EmailLogin,
  LoginCode,
  LoginCodeInvalidHttpError,
  LoginEmailNotSentHttpError,
} from "@repo/contract/email-login"
import { DomainNotAllowedHttpError } from "@repo/contract/login-policies"
import { Config, Effect, Layer, Schema, String } from "effect"
import { SecureRandom } from "effect/crypto"
import { RateLimiter } from "effect/persistence"
import { PostgresRateLimiterLayer } from "./infrastructure/postgres-rate-limiter.ts"
import { EmailService } from "../email/application/email-service.ts"
import { EmailServiceLayer } from "../email/infrastructure/email-service-layer.ts"
import { UserService, UserServiceLayer } from "../user/application/user-service.ts"

const loginEmail = (code: LoginCode, link: string) => ({
  subject: `${code} is your login code`,
  text: `Your login code is ${code}. Or open this link in the browser where you asked for it:

${link}

It works once, for 15 minutes. Give the code to nobody. If you didn't ask for it, ignore this email.
`,
})

const EmailChallenge = Schema.Struct({ email: EmailAddress, code: LoginCode })

export const EmailLoginLayerNoDeps = AuthMethod.layer(
  EmailLogin,
  EmailChallenge,
  Effect.gen(function* () {
    const baseUrl = yield* Config.URL("BASE_URL")
    const users = yield* UserService
    const emails = yield* EmailService
    const secureRandom = yield* SecureRandom.SecureRandom
    const withRateLimit = yield* RateLimiter.makeWithRateLimiter

    return {
      start: Effect.fnUntraced(function* ({ email, redirectTo }) {
        yield* users
          .requireAllowedDomain(email)
          .pipe(Effect.catchTag("DomainNotAllowedError", () => DomainNotAllowedHttpError.make({})))

        const network = yield* getClientNetwork
        const number = yield* secureRandom.intBetween(0, 99_999_999)
        const code = LoginCode.make(String.padStart(8, "0")(`${number}`))
        const search = new URLSearchParams({ code })

        if (redirectTo !== undefined) {
          search.set("redirectTo", redirectTo)
        }

        const link = new URL(`/login?${search}`, baseUrl).href

        // The limit per network is checked first, so that one network cannot use up the limit of an address.
        yield* emails.sendEmail({ to: email, ...loginEmail(code, link) }).pipe(
          Effect.tapError((error) => Effect.logError("A login email was not sent", error)),
          Effect.catchTag("EmailNotSentError", () => LoginEmailNotSentHttpError.make({})),
          withRateLimit({ key: `login-email/${email}`, limit: 20, window: "1 hour" }),
          withRateLimit({ key: `login-email-per-network/${network}/${email}`, limit: 5, window: "1 hour" }),
        )

        return { challenge: { email, code } }
      }),

      confirm: ({ code }, challenge) =>
        code === challenge.code
          ? Effect.succeed({ email: challenge.email })
          : LoginCodeInvalidHttpError.make({}),
    } satisfies AuthMethod.Handlers<typeof EmailLogin, typeof EmailChallenge>
  }),
)

export const EmailLoginLayer = EmailLoginLayerNoDeps.pipe(
  Layer.provide([UserServiceLayer, EmailServiceLayer, SecureRandom.layerWebCrypto, PostgresRateLimiterLayer]),
)
