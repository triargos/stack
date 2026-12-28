import { RecentlyLoggedInUser } from "@repo/contract/recent-login"
import {
  AuthenticatorCode,
  EnabledTwoFactor,
  PendingTwoFactor,
  recoveryCodeFromRandom,
  type RecoveryCode,
  type TwoFactorCode,
  twoFactorSecretFromRandom,
} from "@repo/domain/two-factor"
import {
  TwoFactorCodeInvalidError,
  TwoFactorCodeRequiredError,
  TwoFactorSetupNotStartedError,
} from "@repo/domain/two-factor-error"
import { TwoFactorRepository } from "@repo/domain/two-factor-repository"
import type { UserId } from "@repo/domain/user"
import { Config, Context, DateTime, Effect, Layer, Option, Schema } from "effect"
import { Digest, SecureRandom } from "effect/crypto"
import { Hex } from "effect/encoding"
import { EmailSender } from "../../email/application/email-sender.ts"
import { Sessions } from "../../session/application/sessions.ts"
import { BetterAuthSessionsLayer } from "../../session/infrastructure/better-auth-sessions.ts"
import { DrizzleTwoFactorRepositoryLayer } from "../infrastructure/drizzle-two-factor-repository.ts"
import { AuthenticatorCodes, AuthenticatorCodesLayer, type FindTimeStepInput } from "./authenticator-codes.ts"

const RECOVERY_CODE_COUNT = 8

export type RequireTwoFactorCodeRequest = {
  readonly userId: UserId
  readonly code: Option.Option<TwoFactorCode>
}

/** Off until a person turns it on. What changes it needs a recent login, so it takes the person from there. */
export class TwoFactorService extends Context.Service<TwoFactorService>()(
  "@repo/modules/two-factor/application/two-factor-service/TwoFactorService",
  {
    make: Effect.gen(function* () {
      const repository = yield* TwoFactorRepository
      const authenticatorCodes = yield* AuthenticatorCodes
      const sessions = yield* Sessions
      const secureRandom = yield* SecureRandom.SecureRandom
      const digest = yield* Digest.Digest
      const emails = yield* EmailSender
      const { host: issuer } = yield* Config.URL("BASE_URL")

      const requireTimeStep = Effect.fnUntraced(function* (input: FindTimeStepInput) {
        const timeStep = yield* authenticatorCodes.findTimeStep(input)

        return yield* Effect.fromOption(timeStep, () => TwoFactorCodeInvalidError.make({}))
      })

      const hashRecoveryCode = (code: RecoveryCode) =>
        digest
          .digest(Digest.sha256, new TextEncoder().encode(code))
          .pipe(Effect.map(Hex.encode), Effect.orDie)

      const useTwoFactorCode = Effect.fnUntraced(function* (input: {
        readonly twoFactor: EnabledTwoFactor
        readonly code: TwoFactorCode
        readonly now: DateTime.Utc
      }) {
        const { code, now } = input
        const { userId, secret } = input.twoFactor

        if (Schema.is(AuthenticatorCode)(code)) {
          const timeStep = yield* requireTimeStep({ secret, code, now })
          yield* repository.useAuthenticatorCode({ userId, timeStep })
        } else {
          const recoveryCodeHash = yield* hashRecoveryCode(code)
          yield* repository.useRecoveryCode({ userId, recoveryCodeHash })
        }
      })

      /** So that the person learns of a change they did not make. The change stands even when the email fails. */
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
        hasEnabledTwoFactor: Effect.fn("TwoFactorService.hasEnabledTwoFactor")(function* (userId: UserId) {
          const twoFactor = yield* repository.findTwoFactorByUserId({ userId })

          return Option.exists(twoFactor, Schema.is(EnabledTwoFactor))
        }),

        /** Returns the `otpauth:` URI that an authenticator app reads from a QR code. */
        startTwoFactorSetup: Effect.gen(function* () {
          const { userId, email } = yield* RecentlyLoggedInUser
          const secret = yield* Effect.map(secureRandom.randomBytes(32), twoFactorSecretFromRandom)
          yield* repository.savePendingTwoFactor({ after: PendingTwoFactor.make({ userId, secret }) })
          const query = new URLSearchParams({ secret, issuer })

          return `otpauth://totp/${encodeURIComponent(`${issuer}:${email}`)}?${query}`
        }).pipe(Effect.withSpan("TwoFactorService.startTwoFactorSetup")),

        /** Returns the recovery codes, which are stored only as hashes. */
        enableTwoFactor: Effect.fn("TwoFactorService.enableTwoFactor")(function* (code: AuthenticatorCode) {
          const { userId, email } = yield* RecentlyLoggedInUser

          const pending = yield* repository
            .findTwoFactorByUserId({ userId })
            .pipe(
              Effect.map(Option.filter(Schema.is(PendingTwoFactor))),
              Effect.flatMap(Effect.fromOption(() => TwoFactorSetupNotStartedError.make({}))),
            )

          const now = yield* DateTime.now

          const timeStep = yield* requireTimeStep({ secret: pending.secret, code, now })

          const recoveryCodes = yield* secureRandom
            .randomBytes(16)
            .pipe(Effect.map(recoveryCodeFromRandom), Effect.replicateEffect(RECOVERY_CODE_COUNT))

          const recoveryCodeHashes = yield* Effect.forEach(recoveryCodes, hashRecoveryCode, {
            concurrency: 1,
          })

          yield* repository.enableTwoFactor({ before: pending, timeStep, recoveryCodeHashes })
          // Whoever logged in before without a code has to log in again with one.
          yield* sessions.endOtherSessions
          yield* notify(email, "on")

          return recoveryCodes
        }),

        /** Also drops a setup that was never finished. */
        disableTwoFactor: Effect.gen(function* () {
          const { userId, email } = yield* RecentlyLoggedInUser
          yield* repository.disableTwoFactor({ userId })
          yield* notify(email, "off")
        }).pipe(Effect.withSpan("TwoFactorService.disableTwoFactor")),

        /** Every login passes here. It asks for nothing until the person has turned two-factor authentication on. */
        requireTwoFactorCode: Effect.fn("TwoFactorService.requireTwoFactorCode")(function* (
          request: RequireTwoFactorCodeRequest,
        ) {
          const { userId } = request
          const found = yield* repository.findTwoFactorByUserId({ userId })
          const enabled = Option.filter(found, Schema.is(EnabledTwoFactor))

          if (Option.isSome(enabled)) {
            const code = yield* Effect.fromOption(request.code, () => TwoFactorCodeRequiredError.make({}))
            const now = yield* DateTime.now
            yield* repository.takeTwoFactorTry({ userId, now })
            yield* useTwoFactorCode({ twoFactor: enabled.value, code, now })
          }
        }),
      }
    }),
  },
) {}

export const TwoFactorServiceLayerNoDeps = Layer.effect(TwoFactorService, TwoFactorService.make)

export const TwoFactorServiceLayer = TwoFactorServiceLayerNoDeps.pipe(
  Layer.provide([
    DrizzleTwoFactorRepositoryLayer,
    AuthenticatorCodesLayer,
    BetterAuthSessionsLayer,
    SecureRandom.layerWebCrypto,
    Digest.layerWebCrypto,
  ]),
)
