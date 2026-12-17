import { NoteRepository } from "@repo/application/note"
import { Effect, Layer } from "effect"
import { Db } from "../db.ts"
import { noteRowFromNote } from "./note-row.ts"
import { note } from "./note-table.ts"

export const DrizzleNoteRepository = Layer.effect(
  NoteRepository,
  Effect.gen(function* () {
    const db = yield* Db

    return NoteRepository.of({
      insertNote: Effect.fn("DrizzleNoteRepository.insertNote")(function* (value) {
        yield* db.insert(note).values(noteRowFromNote(value)).pipe(Effect.orDie)
      }),
    })
  }),
)
