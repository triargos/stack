import type { EmailAddress } from "@repo/domain/email-address"
import {
  LOGIN_ATTEMPT_DURATION,
  LoginAttempt,
  LoginAttemptId,
  LoginCode,
  requireLoginCode,
} from "@repo/domain/login-attempt"
import { LoginAttemptRepository } from "@repo/domain/login-attempt-repository"
import type { TwoFactorCode } from "@repo/domain/two-factor"
import { Config, Context, DateTime, Effect, Layer, type Option, String } from "effect"
import { SecureRandom } from "effect/crypto"
import { EmailSender } from "../../email/application/email-sender.ts"
import { Sessions } from "../../session/application/sessions.ts"
import { BetterAuthSessionsLayer } from "../../session/infrastructure/better-auth-sessions.ts"
import { TwoFactorService, TwoFactorServiceLayer } from "../../two-factor/application/two-factor-service.ts"
import { UserService, UserServiceLayer } from "../../user/application/user-service.ts"
import { DrizzleLoginAttemptRepositoryLayer } from "../infrastructure/drizzle-login-attempt-repository.ts"

export type ConfirmLoginRequest = {
  readonly loginAttemptId: LoginAttemptId
  readonly code: LoginCode
  readonly twoFactorCode: Option.Option<TwoFactorCode>
}

const loginEmailText = ({ code, url }: { readonly code: LoginCode; readonly url: string }) =>
  `Your login code is ${code}. Or open this link in the browser where you asked for it:

${url}

It works once, for 15 minutes. Give the code to nobody. If you didn't ask for it, ignore this email.
`

const loginEmail = (code: LoginCode, baseUrl: string) => ({
  subject: `${code} is your login code`,
  text: loginEmailText({ code, url: `${baseUrl}/login?code=${code}` }),
})

const noAccountEmail = (baseUrl: string) => ({
  subject: "You have no account",
  text: `Someone, probably you, wants to log in to ${baseUrl} with this address. It has no account there, and registration is closed.

Try your other address, or ask who runs the app. If it wasn't you, ignore this email.
`,
})

export class LoginService extends Context.Service<LoginService>()(
  "@repo/modules/login/application/login-service/LoginService",
  {
    make: Effect.gen(function* () {
      const loginAttempts = yield* LoginAttemptRepository
      const users = yield* UserService
      const twoFactor = yield* TwoFactorService
      const sessions = yield* Sessions
      const emails = yield* EmailSender
      const secureRandom = yield* SecureRandom.SecureRandom
      const baseUrl = yield* Config.String("BASE_URL")

      return {
        /**
         * Emails a code to anyone the policy lets log in. An address without an account, while registration is closed,
         * gets an email that says so: the answer here is the same, so it tells nobody who has an account.
         */
        startLogin: Effect.fn("LoginService.startLogin")(function* (email: EmailAddress) {
          const now = yield* DateTime.now
          const uuid = yield* secureRandom.uuidV4()
          const number = yield* secureRandom.intBetween(0, 99_999_999)

          const code = LoginCode.make(String.padStart(8, "0")(`${number}`))

          const content = yield* users.requireLoginAllowed(email).pipe(
            Effect.as(loginEmail(code, baseUrl)),
            Effect.catchTag("RegistrationClosedError", () => Effect.succeed(noAccountEmail(baseUrl))),
          )

          const attempt = LoginAttempt.make({
            loginAttemptId: LoginAttemptId.make(uuid),
            email,
            code,
            expiresAt: DateTime.addDuration(now, LOGIN_ATTEMPT_DURATION),
          })

          yield* loginAttempts.insertLoginAttempt({ after: attempt, now })
          yield* emails.sendEmail({ to: email, ...content })

          return attempt.loginAttemptId
        }),

        /** The one way to a session. */
        confirmLogin: Effect.fn("LoginService.confirmLogin")(function* ({
          loginAttemptId,
          code,
          twoFactorCode,
        }: ConfirmLoginRequest) {
          const now = yield* DateTime.now
          const attempt = yield* loginAttempts.takeLoginAttemptTry({ loginAttemptId, now })
          yield* Effect.fromResult(requireLoginCode({ attempt, code }))

          const userId = yield* users.findOrRegisterUser(attempt.email)
          yield* twoFactor.requireTwoFactorCode({ userId, code: twoFactorCode })

          yield* loginAttempts.finishLoginAttempt({ loginAttemptId })
          yield* sessions.startSession({ userId })
        }),
      }
    }),
  },
) {}

export const LoginServiceLayerNoDeps = Layer.effect(LoginService, LoginService.make)

export const LoginServiceLayer = LoginServiceLayerNoDeps.pipe(
  Layer.provide([
    DrizzleLoginAttemptRepositoryLayer,
    UserServiceLayer,
    TwoFactorServiceLayer,
    BetterAuthSessionsLayer,
    SecureRandom.layerWebCrypto,
  ]),
)
