import { Context, type Effect, type Schema } from "effect"

export class EncryptionService extends Context.Service<
  EncryptionService,
  {
    encrypt<A>(schema: Schema.Codec<A, Schema.Json>, value: A): Effect.Effect<string>
    decrypt<A>(schema: Schema.Codec<A, Schema.Json>, encrypted: string): Effect.Effect<A>
  }
>()("@repo/modules/encryption/application/encryption-service/EncryptionService") {}
