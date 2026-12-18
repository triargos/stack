import { Schema } from "effect"
import { UserId } from "../user/user-id.ts"
import { NoteId } from "./note-id.ts"
import { NoteText } from "./note-text.ts"

export const Note = Schema.Struct({
  noteId: NoteId,
  text: NoteText,
  createdBy: UserId,
  createdAt: Schema.DateTimeUtc,
})

export type Note = typeof Note.Type
