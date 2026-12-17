import { assert, layer } from "@effect/vitest"
import { type InsertNoteInput, Note, NoteRepository, NoteText, NoteTextInvalidError } from "@repo/domain/note"
import { UserId } from "@repo/domain/user"
import { Context, DateTime, Effect, Layer, Ref } from "effect"
import { SecureRandom } from "effect/crypto"
import { TestClock } from "effect/testing"
import { CreateNoteService } from "../src/note/application/create-note-service.ts"

class InsertedNotes extends Context.Service<InsertedNotes, Ref.Ref<ReadonlyArray<InsertNoteInput>>>()(
  "@repo/application/test/create-note-service.test/InsertedNotes",
) {}

/** The repository port as a fake that records each insert, so the use case runs without a database. */
const RecordingNoteRepository = Layer.effect(
  NoteRepository,
  Effect.gen(function* () {
    const insertedNotes = yield* InsertedNotes

    return NoteRepository.of({
      insertNote: (input) => Ref.update(insertedNotes, (inputs) => [...inputs, input]),
    })
  }),
)

const TestLayer = CreateNoteService.layerNoDeps.pipe(
  Layer.provide([RecordingNoteRepository, SecureRandom.layerWebCrypto]),
  Layer.provideMerge(Layer.effect(InsertedNotes, Ref.make<ReadonlyArray<InsertNoteInput>>([]))),
)

const insertedNotes = InsertedNotes.use(Ref.get)

const alice = UserId.make("alice")

const now = DateTime.makeUnsafe("2026-03-01T10:00:00.000Z")

layer(TestLayer)("CreateNoteService", (it) => {
  it.effect("inserts the note with its author and the current time", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(now.pipe(DateTime.toEpochMillis))
      const insertsBefore = yield* insertedNotes
      const createNoteService = yield* CreateNoteService

      const noteId = yield* createNoteService.createNote({ text: "Buy milk", createdBy: alice })

      const insertsAfter = yield* insertedNotes
      const note = Note.make({ noteId, text: NoteText.make("Buy milk"), createdBy: alice, createdAt: now })
      assert.deepStrictEqual(insertsAfter, [...insertsBefore, { after: note }])
    }),
  )

  it.effect("refuses text that is only whitespace and inserts nothing", () =>
    Effect.gen(function* () {
      const insertsBefore = yield* insertedNotes
      const createNoteService = yield* CreateNoteService

      const error = yield* createNoteService.createNote({ text: "   ", createdBy: alice }).pipe(Effect.flip)

      const insertsAfter = yield* insertedNotes
      assert.deepStrictEqual(error, NoteTextInvalidError.make({ text: "   " }))
      assert.deepStrictEqual(insertsAfter, insertsBefore)
    }),
  )
})
