import { CurrentUser } from "@repo/contract/identity"
import { AuthenticatorRepository } from "@repo/domain/authenticator-repository"
import {
  AuthenticatorCode,
  authenticatorSecretFromRandom,
  EnabledAuthenticator,
  PendingAuthenticator,
  type RecoveryCode,
  recoveryCodeFromRandom,
  type TwoFactorCode,
} from "@repo/domain/two-factor"
import {
  AuthenticatorAlreadyEnabledError,
  AuthenticatorSetupOverError,
  TwoFactorCodeInvalidError,
} from "@repo/domain/two-factor-error"
import type { UserId } from "@repo/domain/user"
import { Config, Context, DateTime, Effect, Layer, Option, Schema } from "effect"
import { Digest, SecureRandom } from "effect/crypto"
import { EmailService } from "../../email/application/email-service.ts"
import { EmailServiceLayer } from "../../email/infrastructure/email-service-layer.ts"
import { SessionService } from "../../session/application/session-service.ts"
import { BetterAuthSessionServiceLayer } from "../../session/infrastructure/better-auth-session-service.ts"
import { DrizzleAuthenticatorRepositoryLayer } from "../infrastructure/drizzle-authenticator-repository.ts"
import { AuthenticatorCodes, AuthenticatorCodesLayer } from "./authenticator-codes.ts"

const RECOVERY_CODE_COUNT = 8

const isAuthenticatorCode = Schema.is(AuthenticatorCode)

export class AuthenticatorService extends Context.Service<AuthenticatorService>()(
  "@repo/modules/two-factor/application/authenticator-service/AuthenticatorService",
  {
    make: Effect.gen(function* () {
      const repository = yield* AuthenticatorRepository
      const authenticatorCodes = yield* AuthenticatorCodes
      const sessions = yield* SessionService
      const secureRandom = yield* SecureRandom.SecureRandom
      const digest = yield* Digest.Digest
      const emails = yield* EmailService
      const { host: issuer } = yield* Config.URL("BASE_URL")

      const findPending = Effect.fnUntraced(function* (userId: UserId) {
        const authenticator = yield* repository.findByUserId(userId)

        return Option.filter(authenticator, Schema.is(PendingAuthenticator))
      })

      const requireTimeStep = Effect.fnUntraced(function* (
        { secret }: PendingAuthenticator | EnabledAuthenticator,
        code: AuthenticatorCode,
      ) {
        const now = yield* DateTime.now
        const timeStep = yield* authenticatorCodes.findTimeStep({ secret, code, now })

        return yield* Effect.fromOption(timeStep, () => TwoFactorCodeInvalidError.make({}))
      })

      const hashRecoveryCode = (code: RecoveryCode) =>
        Effect.orDie(digest.digestHex(Digest.sha256, new TextEncoder().encode(code)))

      const useAuthenticatorCode = Effect.fnUntraced(function* (userId: UserId, code: AuthenticatorCode) {
        const authenticator = yield* repository
          .findByUserId(userId)
          .pipe(
            Effect.map(Option.filter(Schema.is(EnabledAuthenticator))),
            Effect.flatMap(Effect.fromOption(() => TwoFactorCodeInvalidError.make({}))),
          )

        const timeStep = yield* requireTimeStep(authenticator, code)

        return yield* repository.useTimeStep({ userId, timeStep })
      })

      /** Reads no secret, so that it is a way back in when the key for it is gone. */
      const useRecoveryCode = Effect.fnUntraced(function* (userId: UserId, code: RecoveryCode) {
        const recoveryCodeHash = yield* hashRecoveryCode(code)

        return yield* repository.useRecoveryCode({ userId, recoveryCodeHash })
      })

      const notify = (to: string, change: string) =>
        emails
          .sendEmail({
            to,
            subject: `Two-factor authentication was turned ${change}`,
            text: `Two-factor authentication for your account at ${issuer} was turned ${change}.

If it wasn't you, someone else can read your email: secure your mailbox first, then log in and log out all other browsers.
`,
          })
          .pipe(Effect.catch((error) => Effect.logError("No email about a two-factor change", error)))

      return {
        isEnabled: (userId: UserId) => repository.isEnabled(userId),

        /** Answers what the QR code holds. */
        setUp: Effect.gen(function* () {
          const { id: userId, email } = yield* CurrentUser
          const secret = yield* Effect.map(secureRandom.randomBytes(32), authenticatorSecretFromRandom)
          const isSaved = yield* repository.savePending(PendingAuthenticator.make({ userId, secret }))
          yield* isSaved ? Effect.void : AuthenticatorAlreadyEnabledError.make({})
          const query = new URLSearchParams({ secret, issuer })

          return `otpauth://totp/${encodeURIComponent(`${issuer}:${email}`)}?${query}`
        }).pipe(Effect.withSpan("AuthenticatorService.setUp")),

        enable: Effect.fn("AuthenticatorService.enable")(function* (code: AuthenticatorCode) {
          const { id: userId, email } = yield* CurrentUser

          const pending = yield* findPending(userId).pipe(
            Effect.flatMap(Effect.fromOption(() => AuthenticatorSetupOverError.make({}))),
          )

          const timeStep = yield* requireTimeStep(pending, code)

          const recoveryCodes = yield* secureRandom
            .randomBytes(16)
            .pipe(Effect.map(recoveryCodeFromRandom), Effect.replicateEffect(RECOVERY_CODE_COUNT))

          const recoveryCodeHashes = yield* Effect.forEach(recoveryCodes, hashRecoveryCode, {
            concurrency: 1,
          })

          const isEnabled = yield* repository.enable({ pending, timeStep, recoveryCodeHashes })
          yield* isEnabled ? Effect.void : AuthenticatorSetupOverError.make({})
          // Whoever logged in before without a code has to log in again with one.
          yield* sessions.endOthers
          yield* notify(email, "on")

          return recoveryCodes
        }),

        disable: Effect.gen(function* () {
          const { id: userId, email } = yield* CurrentUser
          const wasEnabled = yield* repository.delete(userId)
          yield* wasEnabled ? notify(email, "off") : Effect.void
        }).pipe(Effect.withSpan("AuthenticatorService.disable")),

        useCode: Effect.fn("AuthenticatorService.useCode")(function* (userId: UserId, code: TwoFactorCode) {
          const isUsed = yield* isAuthenticatorCode(code)
            ? useAuthenticatorCode(userId, code)
            : useRecoveryCode(userId, code)

          return yield* isUsed ? Effect.void : TwoFactorCodeInvalidError.make({})
        }),
      }
    }),
  },
) {}

export const AuthenticatorServiceLayerNoDeps = Layer.effect(AuthenticatorService, AuthenticatorService.make)

export const AuthenticatorServiceLayer = AuthenticatorServiceLayerNoDeps.pipe(
  Layer.provide([
    DrizzleAuthenticatorRepositoryLayer,
    AuthenticatorCodesLayer,
    BetterAuthSessionServiceLayer,
    EmailServiceLayer,
    SecureRandom.layerWebCrypto,
    Digest.layerWebCrypto,
  ]),
)
