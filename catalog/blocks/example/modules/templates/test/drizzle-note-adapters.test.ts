import { assert, layer } from "@effect/vitest"
import { NoteView } from "@repo/contract/note-view"
import { Note, NoteId, NoteNotFoundError, NoteRepository, NoteText } from "@repo/domain/note"
import { UserId } from "@repo/domain/user"
import { Array, DateTime, Effect, Layer } from "effect"
import { SecureRandom } from "effect/crypto"
import { DrizzleNoteRepository } from "../src/note/infrastructure/drizzle-note-repository.ts"
import { DrizzleNoteViews } from "../src/note/infrastructure/drizzle-note-views.ts"
import { NoteViews } from "../src/note/view/note-views.ts"

// Runs against the database in DATABASE_URL once `pnpm db:migrate` ran. Every note gets a fresh id, so runs never collide.
const TestLayer = Layer.mergeAll(
  DrizzleNoteRepository.layer,
  DrizzleNoteViews.layer,
  SecureRandom.layerWebCrypto,
)

const freshNoteId = SecureRandom.SecureRandom.use((secureRandom) => secureRandom.uuidV7()).pipe(
  Effect.map((uuid) => NoteId.make(uuid)),
)

layer(TestLayer)("DrizzleNoteRepository and DrizzleNoteViews", (it) => {
  it.effect("read an inserted note back as a NoteView with every field as it was stored", () =>
    Effect.gen(function* () {
      const noteRepository = yield* NoteRepository
      const noteViews = yield* NoteViews
      const noteId = yield* freshNoteId

      const alice = UserId.make("alice")
      const createdAt = DateTime.makeUnsafe("2026-03-01T10:00:00.123Z")
      const note = Note.make({ noteId, text: NoteText.make("Buy milk"), createdBy: alice, createdAt })

      yield* noteRepository.insertNote({ after: note })

      const found = yield* noteViews.getNoteById({ noteId })
      const listed = yield* noteViews.listNotes
      const expected = NoteView.make({ noteId, text: "Buy milk", createdBy: alice, createdAt })
      assert.deepStrictEqual(found, expected)
      assert.deepStrictEqual(
        Array.filter(listed, (listedNote) => listedNote.noteId === noteId),
        [expected],
      )
    }),
  )

  it.effect("getNoteById fails with NoteNotFoundError when no note has the id", () =>
    Effect.gen(function* () {
      const noteViews = yield* NoteViews
      const noteId = yield* freshNoteId

      const error = yield* noteViews.getNoteById({ noteId }).pipe(Effect.flip)

      assert.deepStrictEqual(error, NoteNotFoundError.make({ noteId }))
    }),
  )
})
