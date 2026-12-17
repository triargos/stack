import { NoteId } from "@repo/domain/note"
import { UserId } from "@repo/domain/user"
import { Schema } from "effect"

export const NoteView = Schema.Struct({
  noteId: NoteId,
  text: Schema.String,
  createdBy: UserId,
  createdAt: Schema.DateTimeUtc,
})

export type NoteView = typeof NoteView.Type
