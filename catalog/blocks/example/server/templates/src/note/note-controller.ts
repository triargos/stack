import { CreateNoteService } from "@repo/application/create-note-service"
import { DrizzleNoteViews } from "@repo/application/drizzle-note-views"
import { NoteViews } from "@repo/application/note-views"
import { Api } from "@repo/contract/api"
import { CurrentUser } from "@repo/contract/identity"
import { noteHttpErrorFromNoteError } from "@repo/contract/note-http-errors"
import { Effect, Layer } from "effect"
import { HttpApiBuilder } from "effect/http-api"

const NoteControllerNoDeps = HttpApiBuilder.group(
  Api,
  "notes",
  Effect.fn(function* (handlers) {
    const createNoteService = yield* CreateNoteService
    const noteViews = yield* NoteViews

    return handlers.handleAll({
      createNote: Effect.fn("NoteController.createNote")(function* ({ payload }) {
        const currentUser = yield* CurrentUser

        const noteId = yield* createNoteService.createNote({
          text: payload.text,
          createdBy: currentUser.userId,
        })

        return yield* noteViews.getNoteById({ noteId })
      }, Effect.mapError(noteHttpErrorFromNoteError)),
      listNotes: () => noteViews.listNotes,
    })
  }),
)

export const NoteController = NoteControllerNoDeps.pipe(
  Layer.provide([CreateNoteService.layer, DrizzleNoteViews.layer]),
)
