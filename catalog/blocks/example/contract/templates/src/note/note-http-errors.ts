import { Effect, Schema } from "effect"

export class NoteTextInvalidHttpError extends Schema.TaggedError<NoteTextInvalidHttpError>()(
  "NoteTextInvalidHttpError",
  {
    message: Schema.String.pipe(
      Schema.withConstructorDefault(Effect.succeed("Write some text for the note.")),
    ),
  },
  { httpApiStatus: 422 },
) {}

export class NoteNotFoundHttpError extends Schema.TaggedError<NoteNotFoundHttpError>()(
  "NoteNotFoundHttpError",
  { message: Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed("This note doesn't exist."))) },
  { httpApiStatus: 404 },
) {}
