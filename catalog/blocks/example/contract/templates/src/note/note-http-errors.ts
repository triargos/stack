import type { NoteError } from "@repo/domain/note"
import { Effect, Match, Schema } from "effect"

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

export class NoteNotFoundHttpError extends Schema.TaggedError<
  NoteNotFoundHttpError,
  { readonly brand: unique symbol }
>()(
  "NoteNotFoundHttpError",
  { message: Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed("This note doesn't exist."))) },
  { httpApiStatus: 404 },
) {}

export const noteHttpErrorFromNoteError = (error: NoteError) =>
  Match.valueTags(error, {
    NoteTextInvalidError: () => NoteTextInvalidHttpError.make({}),
    NoteNotFoundError: () => NoteNotFoundHttpError.make({}),
  })
