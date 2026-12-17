import { CreateNoteService, NoteViews } from "@repo/application/note"
import { Api, CurrentUser } from "@repo/contract"
import { NoteTextInvalidHttpError } from "@repo/contract/note"
import { DrizzleNoteRepository, DrizzleNoteViews } from "@repo/db/note"
import { Effect, Layer } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpApiBuilder } from "effect/http-api"

const NoteControllerNoDeps = HttpApiBuilder.group(
  Api,
  "notes",
  Effect.fn(function* (handlers) {
    const createNoteService = yield* CreateNoteService
    const noteViews = yield* NoteViews

    return handlers.handleAll({
      createNote: ({ payload }) =>
        Effect.gen(function* () {
          const currentUser = yield* CurrentUser

          const id = yield* createNoteService.createNote({
            text: payload.text,
            createdBy: currentUser.userId,
          })

          return { id }
        }).pipe(Effect.catchTag("NoteTextInvalidError", () => NoteTextInvalidHttpError.make({}))),
      listNotes: () => noteViews.listNotes,
    })
  }),
)

export const NoteController = NoteControllerNoDeps.pipe(
  Layer.provide(CreateNoteService.layer),
  Layer.provide([DrizzleNoteRepository, DrizzleNoteViews, SecureRandom.layerWebCrypto]),
)
