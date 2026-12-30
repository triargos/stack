import { Effect, Schema } from "effect"

export const errorMessage = (text: string) =>
  Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(text)))
