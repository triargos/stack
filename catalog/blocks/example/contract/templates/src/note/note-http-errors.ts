import { Schema } from "effect"
import { errorMessage } from "../error-message.ts"

export class NoteTextInvalidHttpError extends Schema.TaggedError<
  NoteTextInvalidHttpError,
  { readonly brand: unique symbol }
>()(
  "NoteTextInvalidHttpError",
  {
    message: errorMessage("Write some text for the note."),
  },
  { httpApiStatus: 422 },
) {}

export class NoteNotFoundHttpError extends Schema.TaggedError<
  NoteNotFoundHttpError,
  { readonly brand: unique symbol }
>()("NoteNotFoundHttpError", { message: errorMessage("This note doesn't exist.") }, { httpApiStatus: 404 }) {}
