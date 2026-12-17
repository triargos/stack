import { Db } from "@repo/db/db"
import { noteTable } from "@repo/db/note-table"
import { NoteView } from "@repo/contract/note-view"
import { NoteNotFoundError } from "@repo/domain/note"
import { desc, eq } from "drizzle-orm"
import { Array, DateTime, Effect, Layer, Option, Schema } from "effect"
import { NoteViews } from "../view/note-views.ts"

type NoteRow = typeof noteTable.$inferSelect

const noteViewFieldsFromRow = (row: NoteRow): typeof NoteView.Encoded => ({
  noteId: row.id,
  text: row.text,
  createdBy: row.createdBy,
  createdAt: DateTime.fromDateUnsafe(row.createdAt),
})

/** A row that does not decode is corrupt: it dies. */
const noteViewFromRow = (row: NoteRow) =>
  Schema.decodeEffect(NoteView)(noteViewFieldsFromRow(row)).pipe(Effect.orDie)

const make = Effect.gen(function* () {
  const db = yield* Db

  return NoteViews.of({
    getNoteById: Effect.fn("DrizzleNoteViews.getNoteById")(function* ({ noteId }) {
      const rows = yield* db.select().from(noteTable).where(eq(noteTable.id, noteId)).pipe(Effect.orDie)

      return yield* Option.match(Array.head(rows), {
        onNone: () => NoteNotFoundError.make({ noteId }),
        onSome: noteViewFromRow,
      })
    }),
    listNotes: Effect.gen(function* () {
      const rows = yield* db
        .select()
        .from(noteTable)
        .orderBy(desc(noteTable.createdAt), desc(noteTable.id))
        .pipe(Effect.orDie)

      return yield* Effect.forEach(rows, noteViewFromRow, { concurrency: 1 })
    }).pipe(Effect.withSpan("DrizzleNoteViews.listNotes")),
  })
})

const layerNoDeps = Layer.effect(NoteViews, make)

export const DrizzleNoteViews = {
  layerNoDeps,
  layer: layerNoDeps.pipe(Layer.provide(Db.layer)),
}
