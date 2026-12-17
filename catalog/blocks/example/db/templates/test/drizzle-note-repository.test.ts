import { assert, layer } from "@effect/vitest"
import { NoteRepository, NoteViews } from "@repo/application/note"
import { UserId } from "@repo/domain"
import { Note, NoteId, NoteText } from "@repo/domain/note"
import { eq } from "drizzle-orm"
import { Array, DateTime, Effect, Layer } from "effect"
import { SecureRandom } from "effect/crypto"
import { Db } from "../src/db.ts"
import { migrateDatabase } from "../src/migrations.ts"
import { DrizzleNoteRepository } from "../src/note/drizzle-note-repository.ts"
import { DrizzleNoteViews } from "../src/note/drizzle-note-views.ts"
import { note } from "../src/note/note-table.ts"

// Runs against the database in DATABASE_URL.
const TestLayer = Layer.mergeAll(DrizzleNoteRepository, DrizzleNoteViews, SecureRandom.layerWebCrypto).pipe(
  Layer.provideMerge(Layer.effectDiscard(migrateDatabase)),
  Layer.provideMerge(Db.layer),
)

/** A note that only this test knows, removed again when the test ends. */
const insertedNote = Effect.gen(function* () {
  const db = yield* Db
  const secureRandom = yield* SecureRandom.SecureRandom
  const noteRepository = yield* NoteRepository
  const uuid = yield* secureRandom.uuidV7()

  const value = Note.make({
    id: NoteId.make(uuid),
    text: NoteText.make("Buy milk"),
    createdBy: UserId.make("alice"),
    createdAt: DateTime.makeUnsafe("2026-03-01T10:00:00.123Z"),
  })

  yield* Effect.acquireRelease(noteRepository.insertNote(value), () =>
    db.delete(note).where(eq(note.id, value.id)).pipe(Effect.orDie),
  )

  return value
})

layer(TestLayer)("DrizzleNoteRepository and DrizzleNoteViews", (it) => {
  it.effect("lists an inserted note with every field as it was stored", () =>
    Effect.gen(function* () {
      const value = yield* insertedNote
      const noteViews = yield* NoteViews

      const notes = yield* noteViews.listNotes

      assert.deepStrictEqual(
        Array.filter(notes, (listed) => listed.id === value.id),
        [value],
      )
    }).pipe(Effect.scoped),
  )
})
