import { assert, layer } from "@effect/vitest"
import { UserId } from "@repo/domain"
import { Note, NoteText, NoteTextInvalidError } from "@repo/domain/note"
import { Array, Context, DateTime, Effect, Layer, Ref } from "effect"
import { SecureRandom } from "effect/crypto"
import { TestClock } from "effect/testing"
import { CreateNoteService } from "../src/note/create-note-service.ts"
import { NoteRepository } from "../src/note/note-repository.ts"

class StoredNotes extends Context.Service<StoredNotes, Ref.Ref<ReadonlyArray<Note>>>()(
  "@repo/application/test/create-note-service.test/StoredNotes",
) {}

/** The repository port backed by a list, so the use case runs without a database. */
const InMemoryNoteRepository = Layer.effect(
  NoteRepository,
  Effect.gen(function* () {
    const storedNotes = yield* StoredNotes

    return NoteRepository.of({
      insertNote: (note) => Ref.update(storedNotes, (notes) => [...notes, note]),
    })
  }),
)

const TestLayer = CreateNoteService.layer.pipe(
  Layer.provide([InMemoryNoteRepository, SecureRandom.layerWebCrypto]),
  Layer.provideMerge(Layer.effect(StoredNotes, Ref.make<ReadonlyArray<Note>>([]))),
)

const storedNotes = StoredNotes.use(Ref.get)

const alice = UserId.make("alice")

const now = DateTime.makeUnsafe("2026-03-01T10:00:00.000Z")

layer(TestLayer)("CreateNoteService", (it) => {
  it.effect("stores the note with its author and the current time", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(now.pipe(DateTime.toEpochMillis))
      const createNoteService = yield* CreateNoteService

      const id = yield* createNoteService.createNote({ text: "Buy milk", createdBy: alice })

      const notes = yield* storedNotes
      assert.deepStrictEqual(
        Array.filter(notes, (note) => note.id === id),
        [Note.make({ id, text: NoteText.make("Buy milk"), createdBy: alice, createdAt: now })],
      )
    }),
  )

  it.effect("refuses text that is only whitespace and stores nothing", () =>
    Effect.gen(function* () {
      const createNoteService = yield* CreateNoteService
      const notesBefore = yield* storedNotes

      const error = yield* createNoteService.createNote({ text: "   ", createdBy: alice }).pipe(Effect.flip)

      const notesAfter = yield* storedNotes
      assert.deepStrictEqual(error, NoteTextInvalidError.make({ text: "   " }))
      assert.deepStrictEqual(notesAfter, notesBefore)
    }),
  )
})
