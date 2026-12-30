import { Schema } from "effect"
import { errorMessage } from "../error-message.ts"

export class NoteTextInvalidHttpError extends Schema.TaggedError<
  NoteTextInvalidHttpError,
  { readonly brand: unique symbol }
>()(
  "NoteTextInvalidHttpError",
  {
    message: errorMessage("The note is empty and cannot be saved. Please write some text first."),
  },
  { httpApiStatus: 422 },
) {}

export class NoteNotFoundHttpError extends Schema.TaggedError<
  NoteNotFoundHttpError,
  { readonly brand: unique symbol }
>()(
  "NoteNotFoundHttpError",
  {
    message: errorMessage(
      "This note could not be found. Please go back to your notes and choose another one.",
    ),
  },
  { httpApiStatus: 404 },
) {}
