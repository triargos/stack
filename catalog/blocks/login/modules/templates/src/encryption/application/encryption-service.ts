import { Context, type Effect } from "effect"

export type EncryptInput = {
  readonly text: string
  /** Names the row and column it is for. Moved to another one, it does not decrypt. */
  readonly place: string
}

export type DecryptInput = { readonly encrypted: string; readonly place: string }

export class EncryptionService extends Context.Service<
  EncryptionService,
  {
    encrypt(input: EncryptInput): Effect.Effect<string>
    decrypt(input: DecryptInput): Effect.Effect<string>
  }
>()("@repo/modules/encryption/application/encryption-service/EncryptionService") {}
