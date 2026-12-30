import { Schema } from "effect"
import { NoteId } from "./note-id.ts"

export class NoteTextInvalidError extends Schema.TaggedError<NoteTextInvalidError>()("NoteTextInvalidError", {
  text: Schema.String,
}) {}

export class NoteNotFoundError extends Schema.TaggedError<NoteNotFoundError>()("NoteNotFoundError", {
  noteId: NoteId,
}) {}
