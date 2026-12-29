import { Context, type DateTime, type Effect, type Option } from "effect"
import type { UserId } from "../user/user-id.ts"
import type {
  TwoFactorAlreadyEnabledError,
  TwoFactorCodeInvalidError,
  TwoFactorSetupNotStartedError,
  TwoFactorTryLimitExceededError,
} from "./two-factor-error.ts"
import type { PendingTwoFactor, TwoFactor } from "./two-factor.ts"

export class TwoFactorRepository extends Context.Service<
  TwoFactorRepository,
  {
    findTwoFactorByUserId(input: { readonly userId: UserId }): Effect.Effect<Option.Option<TwoFactor>>
    /** Replaces a setup that was never finished. */
    savePendingTwoFactor(input: {
      readonly after: PendingTwoFactor
    }): Effect.Effect<void, TwoFactorAlreadyEnabledError>
    /** `timeStep` is the one of the code that finished the setup. */
    enableTwoFactor(input: {
      readonly before: PendingTwoFactor
      readonly timeStep: number
      readonly recoveryCodeHashes: ReadonlyArray<string>
    }): Effect.Effect<void, TwoFactorSetupNotStartedError>
    disableTwoFactor(input: { readonly userId: UserId }): Effect.Effect<void>
    /** Uses up one of the person's tries, before anyone looks at the code. */
    takeTwoFactorTry(input: {
      readonly userId: UserId
      readonly now: DateTime.Utc
    }): Effect.Effect<void, TwoFactorTryLimitExceededError>
    /** Accepts each time step once, and none before it. Gives the tries back. */
    useAuthenticatorCode(input: {
      readonly userId: UserId
      readonly timeStep: number
    }): Effect.Effect<void, TwoFactorCodeInvalidError>
    /** Accepts each code once. Gives the tries back. */
    useRecoveryCode(input: {
      readonly userId: UserId
      readonly recoveryCodeHash: string
    }): Effect.Effect<void, TwoFactorCodeInvalidError>
  }
>()("@repo/domain/two-factor/two-factor-repository/TwoFactorRepository") {}
