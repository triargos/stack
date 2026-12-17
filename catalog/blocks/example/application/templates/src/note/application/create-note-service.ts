import { createNoteText, Note, NoteId, NoteRepository, type NoteTextInvalidError } from "@repo/domain/note"
import type { UserId } from "@repo/domain/user"
import { Context, DateTime, Effect, Layer } from "effect"
import { SecureRandom } from "effect/crypto"
import { DrizzleNoteRepository } from "../infrastructure/drizzle-note-repository.ts"

export type CreateNoteRequest = { readonly text: string; readonly createdBy: UserId }

export class CreateNoteService extends Context.Service<
  CreateNoteService,
  {
    createNote(request: CreateNoteRequest): Effect.Effect<NoteId, NoteTextInvalidError>
  }
>()("@repo/application/note/application/create-note-service/CreateNoteService", {
  make: Effect.gen(function* () {
    const noteRepository = yield* NoteRepository
    const secureRandom = yield* SecureRandom.SecureRandom

    return {
      createNote: Effect.fn("CreateNoteService.createNote")(function* ({ text, createdBy }) {
        const noteText = yield* Effect.fromResult(createNoteText(text))

        const uuid = yield* secureRandom.uuidV7()
        const createdAt = yield* DateTime.now
        const note = Note.make({ noteId: NoteId.make(uuid), text: noteText, createdBy, createdAt })

        yield* noteRepository.insertNote({ after: note })

        return note.noteId
      }),
    }
  }),
}) {
  static readonly layerNoDeps = Layer.effect(this, this.make)

  static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([DrizzleNoteRepository.layer, SecureRandom.layerWebCrypto]),
  )
}
