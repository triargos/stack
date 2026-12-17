import { NoteId } from "@repo/domain/note"
import { UserId } from "@repo/domain/user"
import { Schema } from "effect"

/** A note as clients read it: the response of `POST /notes` and `GET /notes`. Its own shape, even where it repeats `Note`'s fields. */
export const NoteView = Schema.Struct({
  noteId: NoteId,
  text: Schema.String,
  createdBy: UserId,
  createdAt: Schema.DateTimeUtc,
})

export type NoteView = typeof NoteView.Type
