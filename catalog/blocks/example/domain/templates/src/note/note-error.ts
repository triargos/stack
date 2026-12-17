import { Schema } from "effect"

export class NoteTextInvalidError extends Schema.TaggedError<
  NoteTextInvalidError,
  { readonly brand: unique symbol }
>()("NoteTextInvalidError", { text: Schema.String }) {}
