import { Db } from "@repo/db/db"
import { noteTable } from "@repo/db/note-table"
import { Note, NoteNotFoundError } from "@repo/domain/note"
import { desc, eq } from "drizzle-orm"
import { Array, DateTime, Effect, Layer, Option, Schema } from "effect"
import { NoteViews } from "../view/note-views.ts"

type NoteRow = typeof noteTable.$inferSelect

const noteFieldsFromRow = (row: NoteRow): typeof Note.Encoded => ({
  noteId: row.id,
  text: row.text,
  createdBy: row.createdBy,
  createdAt: DateTime.fromDateUnsafe(row.createdAt),
})

/** A row that does not decode is corrupt: it dies. */
const noteFromRow = (row: NoteRow) => Schema.decodeEffect(Note)(noteFieldsFromRow(row)).pipe(Effect.orDie)

const make = Effect.gen(function* () {
  const db = yield* Db

  return NoteViews.of({
    getNoteById: Effect.fn("DrizzleNoteViews.getNoteById")(function* ({ noteId }) {
      const rows = yield* db.select().from(noteTable).where(eq(noteTable.id, noteId)).pipe(Effect.orDie)

      return yield* Option.match(Array.head(rows), {
        onNone: () => NoteNotFoundError.make({ noteId }),
        onSome: noteFromRow,
      })
    }),
    listNotes: Effect.gen(function* () {
      const rows = yield* db
        .select()
        .from(noteTable)
        .orderBy(desc(noteTable.createdAt), desc(noteTable.id))
        .pipe(Effect.orDie)

      return yield* Effect.forEach(rows, noteFromRow, { concurrency: 1 })
    }).pipe(Effect.withSpan("DrizzleNoteViews.listNotes")),
  })
})

const layerNoDeps = Layer.effect(NoteViews, make)

export const DrizzleNoteViews = {
  layerNoDeps,
  layer: layerNoDeps.pipe(Layer.provide(Db.layer)),
}
