import { Db } from "@repo/db/db"
import { noteTable } from "@repo/db/note-table"
import { type InsertNoteInput, type Note, NoteRepository } from "@repo/domain/note"
import { DateTime, Effect, Layer } from "effect"

type NoteRow = typeof noteTable.$inferInsert

const noteRowFromNote = (note: Note): NoteRow => ({
  id: note.noteId,
  text: note.text,
  createdBy: note.createdBy,
  createdAt: DateTime.toDateUtc(note.createdAt),
})

const make = Effect.gen(function* () {
  const db = yield* Db

  return NoteRepository.of({
    // The id is a fresh uuidv7, so no insert expects a clash: every failure dies.
    insertNote: Effect.fn("DrizzleNoteRepository.insertNote")(function* ({ after }: InsertNoteInput) {
      yield* db.insert(noteTable).values(noteRowFromNote(after)).pipe(Effect.orDie)
    }),
  })
})

const layerNoDeps = Layer.effect(NoteRepository, make)

export const DrizzleNoteRepository = {
  layerNoDeps,
  layer: layerNoDeps.pipe(Layer.provide(Db.layer)),
}
