import { Schema } from "effect"
import { NoteId } from "./note-id.ts"

export class NoteTextInvalidError extends Schema.TaggedError<
  NoteTextInvalidError,
  { readonly brand: unique symbol }
>()("NoteTextInvalidError", { text: Schema.String }) {}

export class NoteNotFoundError extends Schema.TaggedError<
  NoteNotFoundError,
  { readonly brand: unique symbol }
>()("NoteNotFoundError", { noteId: NoteId }) {}

export type NoteError = NoteTextInvalidError | NoteNotFoundError
