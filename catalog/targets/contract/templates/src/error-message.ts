import { Effect, Schema } from "effect"

/** The field `message` of an error that people read: `XError.make({})` has this text. */
export const errorMessage = (text: string) =>
  Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(text)))
