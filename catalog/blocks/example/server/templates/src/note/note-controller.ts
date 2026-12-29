import { CreateNoteService, CreateNoteServiceLayer } from "@repo/modules/create-note-service"
import { DrizzleNoteViewsLayer } from "@repo/modules/drizzle-note-views"
import { NoteViews } from "@repo/modules/note-views"
import { Api } from "@repo/contract/api"
import { CurrentUser } from "@repo/contract/identity"
import { NoteNotFoundHttpError, NoteTextInvalidHttpError } from "@repo/contract/note-http-errors"
import { Effect, Layer } from "effect"
import { HttpApiBuilder } from "effect/http-api"

const refuseTextInvalid = () => Effect.fail(NoteTextInvalidHttpError.make({}))

const refuseNotFound = () => Effect.fail(NoteNotFoundHttpError.make({}))

export const NoteControllerLayerNoDeps = HttpApiBuilder.group(
  Api,
  "notes",
  Effect.fn(function* (handlers) {
    const createNoteService = yield* CreateNoteService
    const noteViews = yield* NoteViews

    return handlers.handleAll({
      createNote: Effect.fn("NoteController.createNote")(
        function* ({ payload }) {
          const currentUser = yield* CurrentUser

          const noteId = yield* createNoteService.createNote({
            text: payload.text,
            createdBy: currentUser.userId,
          })

          return yield* noteViews.getNoteById({ noteId })
        },
        Effect.catchTags({ NoteTextInvalidError: refuseTextInvalid, NoteNotFoundError: refuseNotFound }),
      ),
      listNotes: () => noteViews.listNotes,
    })
  }),
)

export const NoteControllerLayer = NoteControllerLayerNoDeps.pipe(
  Layer.provide([CreateNoteServiceLayer, DrizzleNoteViewsLayer]),
)
