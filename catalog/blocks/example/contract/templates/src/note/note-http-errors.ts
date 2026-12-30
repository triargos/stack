import { Effect, Schema } from "effect"

export class NoteTextInvalidHttpError extends Schema.TaggedError<NoteTextInvalidHttpError>()(
  "NoteTextInvalidHttpError",
  {
    message: Schema.String.pipe(
      Schema.withConstructorDefault(
        Effect.succeed("The note is empty and cannot be saved. Please write some text first."),
      ),
    ),
  },
  { httpApiStatus: 422 },
) {}

export class NoteNotFoundHttpError extends Schema.TaggedError<NoteNotFoundHttpError>()(
  "NoteNotFoundHttpError",
  {
    message: Schema.String.pipe(
      Schema.withConstructorDefault(
        Effect.succeed("This note could not be found. Please go back to your notes and choose another one."),
      ),
    ),
  },
  { httpApiStatus: 404 },
) {}
