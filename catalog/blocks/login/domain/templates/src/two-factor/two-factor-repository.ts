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
    savePendingTwoFactor(input: {
      readonly after: PendingTwoFactor
    }): Effect.Effect<void, TwoFactorAlreadyEnabledError>
    enableTwoFactor(input: {
      readonly before: PendingTwoFactor
      readonly timeStep: number
      readonly recoveryCodeHashes: ReadonlyArray<string>
    }): Effect.Effect<void, TwoFactorSetupNotStartedError>
    disableTwoFactor(input: { readonly userId: UserId }): Effect.Effect<void>
    takeTwoFactorTry(input: {
      readonly userId: UserId
      readonly now: DateTime.Utc
    }): Effect.Effect<void, TwoFactorTryLimitExceededError>
    useAuthenticatorCode(input: {
      readonly userId: UserId
      readonly timeStep: number
    }): Effect.Effect<void, TwoFactorCodeInvalidError>
    useRecoveryCode(input: {
      readonly userId: UserId
      readonly recoveryCodeHash: string
    }): Effect.Effect<void, TwoFactorCodeInvalidError>
  }
>()("@repo/domain/two-factor/two-factor-repository/TwoFactorRepository") {}
