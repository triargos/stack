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
import { UserRepository } from "@repo/domain/user-repository"
import { Config, Context, DateTime, Effect, Layer, type Option, String } from "effect"
import { SecureRandom } from "effect/crypto"
import { EmailService } from "../../email/application/email-service.ts"
import { EmailServiceLayer } from "../../email/infrastructure/email-service-layer.ts"
import { Sessions } from "../../session/application/sessions.ts"
import { BetterAuthSessionsLayer } from "../../session/infrastructure/better-auth-sessions.ts"
import { TwoFactorService, TwoFactorServiceLayer } from "../../two-factor/application/two-factor-service.ts"
import { DrizzleUserRepositoryLayer } from "../../user/infrastructure/drizzle-user-repository.ts"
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

export class LoginService extends Context.Service<LoginService>()(
  "@repo/modules/login/application/login-service/LoginService",
  {
    make: Effect.gen(function* () {
      const loginAttempts = yield* LoginAttemptRepository
      const users = yield* UserRepository
      const twoFactor = yield* TwoFactorService
      const sessions = yield* Sessions
      const emails = yield* EmailService
      const secureRandom = yield* SecureRandom.SecureRandom
      const baseUrl = yield* Config.String("BASE_URL")

      return {
        /** Emails a code to anyone who asks: the answer never tells whether the address has an account. */
        startLogin: Effect.fn("LoginService.startLogin")(function* (email: EmailAddress) {
          const now = yield* DateTime.now
          const uuid = yield* secureRandom.uuidV4()
          const number = yield* secureRandom.intBetween(0, 99_999_999)

          const attempt = LoginAttempt.make({
            loginAttemptId: LoginAttemptId.make(uuid),
            email,
            code: LoginCode.make(String.padStart(8, "0")(`${number}`)),
            expiresAt: DateTime.addDuration(now, LOGIN_ATTEMPT_DURATION),
          })

          yield* loginAttempts.insertLoginAttempt({ after: attempt, now })
          yield* emails
            .sendEmail({
              to: email,
              subject: `${attempt.code} is your login code`,
              text: loginEmailText({ code: attempt.code, url: `${baseUrl}/login?code=${attempt.code}` }),
            })
            .pipe(Effect.orDie)

          return attempt.loginAttemptId
        }),

        /** The one way to a session. A first login creates the user. */
        confirmLogin: Effect.fn("LoginService.confirmLogin")(function* ({
          loginAttemptId,
          code,
          twoFactorCode,
        }: ConfirmLoginRequest) {
          const now = yield* DateTime.now
          const attempt = yield* loginAttempts.takeLoginAttemptTry({ loginAttemptId, now })
          yield* Effect.fromResult(requireLoginCode({ attempt, code }))

          const userId = yield* users.findOrInsertUserByEmail({ email: attempt.email })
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
    DrizzleUserRepositoryLayer,
    TwoFactorServiceLayer,
    BetterAuthSessionsLayer,
    EmailServiceLayer,
    SecureRandom.layerWebCrypto,
  ]),
)
