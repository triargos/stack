import { Note } from "@repo/domain/note"
import { Array, DateTime, Effect, Schema } from "effect"
import type { note } from "./note-table.ts"

type NoteRow = typeof note.$inferSelect

export const noteRowFromNote = (value: Note): NoteRow => ({
  id: value.id,
  text: value.text,
  createdBy: value.createdBy,
  createdAt: DateTime.toDateUtc(value.createdAt),
})

const noteFieldsFromRow = (row: NoteRow): typeof Note.Encoded => ({
  ...row,
  createdAt: DateTime.fromDateUnsafe(row.createdAt),
})

/** A row that does not decode is corrupt: it dies. */
export const notesFromRows = (rows: ReadonlyArray<NoteRow>) =>
  Schema.decodeEffect(Schema.Array(Note))(Array.map(rows, noteFieldsFromRow)).pipe(Effect.orDie)
