import { Context, type Effect, type Option } from "effect"
import type { UserId } from "../user/user-id.ts"
import type { Authenticator, PendingAuthenticator } from "./two-factor.ts"

/** A change that answers `false` found nothing to change: another request was faster, or the code is used up. */
export class AuthenticatorRepository extends Context.Service<
  AuthenticatorRepository,
  {
    isEnabled(userId: UserId): Effect.Effect<boolean>
    findByUserId(userId: UserId): Effect.Effect<Option.Option<Authenticator>>
    /** `false` when one is enabled already. */
    savePending(authenticator: PendingAuthenticator): Effect.Effect<boolean>
    enable(input: {
      readonly pending: PendingAuthenticator
      readonly timeStep: number
      readonly recoveryCodeHashes: ReadonlyArray<string>
    }): Effect.Effect<boolean>
    /** `false` when none was enabled. One whose setup is not finished goes too. */
    delete(userId: UserId): Effect.Effect<boolean>
    useTimeStep(input: { readonly userId: UserId; readonly timeStep: number }): Effect.Effect<boolean>
    useRecoveryCode(input: {
      readonly userId: UserId
      readonly recoveryCodeHash: string
    }): Effect.Effect<boolean>
  }
>()("@repo/domain/two-factor/authenticator-repository/AuthenticatorRepository") {}
