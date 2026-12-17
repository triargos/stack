import { NoteViews } from "@repo/application/note"
import { desc } from "drizzle-orm"
import { Effect, Layer } from "effect"
import { Db } from "../db.ts"
import { notesFromRows } from "./note-row.ts"
import { note } from "./note-table.ts"

export const DrizzleNoteViews = Layer.effect(
  NoteViews,
  Effect.gen(function* () {
    const db = yield* Db

    return NoteViews.of({
      listNotes: Effect.gen(function* () {
        const rows = yield* db
          .select()
          .from(note)
          .orderBy(desc(note.createdAt), desc(note.id))
          .pipe(Effect.orDie)

        return yield* notesFromRows(rows)
      }).pipe(Effect.withSpan("DrizzleNoteViews.listNotes")),
    })
  }),
)
