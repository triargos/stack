import { Effect, Schema } from "effect"

export class NoteTextInvalidHttpError extends Schema.TaggedError<
  NoteTextInvalidHttpError,
  { readonly brand: unique symbol }
>()(
  "NoteTextInvalidHttpError",
  {
    message: Schema.String.pipe(
      Schema.withConstructorDefault(Effect.succeed("Write some text for the note.")),
    ),
  },
  { httpApiStatus: 422 },
) {}
