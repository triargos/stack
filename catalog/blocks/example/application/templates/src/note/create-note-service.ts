import type { UserId } from "@repo/domain"
import { createNoteText, Note, NoteId, type NoteTextInvalidError } from "@repo/domain/note"
import { Context, DateTime, Effect, Layer } from "effect"
import { SecureRandom } from "effect/crypto"
import { NoteRepository } from "./note-repository.ts"

export type CreateNoteRequest = { readonly text: string; readonly createdBy: UserId }

export class CreateNoteService extends Context.Service<
  CreateNoteService,
  {
    createNote(request: CreateNoteRequest): Effect.Effect<NoteId, NoteTextInvalidError>
  }
>()("@repo/application/note/create-note-service/CreateNoteService", {
  make: Effect.gen(function* () {
    const noteRepository = yield* NoteRepository
    const secureRandom = yield* SecureRandom.SecureRandom

    return {
      createNote: Effect.fn("CreateNoteService.createNote")(function* ({ text, createdBy }) {
        const noteText = yield* Effect.fromResult(createNoteText(text))

        const uuid = yield* secureRandom.uuidV7()
        const id = NoteId.make(uuid)
        const createdAt = yield* DateTime.now
        const note = Note.make({ id, text: noteText, createdBy, createdAt })

        yield* noteRepository.insertNote(note)

        return note.id
      }),
    }
  }),
}) {
  static readonly layer = Layer.effect(this, this.make)
}
