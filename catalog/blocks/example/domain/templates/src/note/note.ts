import { Schema } from "effect"
import { UserId } from "../user-id.ts"
import { NoteId } from "./note-id.ts"
import { NoteText } from "./note-text.ts"

export const Note = Schema.Struct({
  id: NoteId,
  text: NoteText,
  createdBy: UserId,
  createdAt: Schema.DateTimeUtc,
})

export type Note = typeof Note.Type
