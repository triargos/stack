import { CreateNoteService, CreateNoteServiceLayer } from "@repo/modules/create-note-service"
import { DrizzleNoteViewsLayer } from "@repo/modules/drizzle-note-views"
import { NoteViews } from "@repo/modules/note-views"
import { Api } from "@repo/contract/api"
import { CurrentUser } from "@repo/contract/identity"
import { NoteNotFoundHttpError, NoteTextInvalidHttpError } from "@repo/contract/note-http-errors"
import type { NoteError } from "@repo/domain/note"
import { Effect, Layer, Match } from "effect"
import { HttpApiBuilder } from "effect/http-api"

const noteHttpErrorFromNoteError = (error: NoteError) =>
  Match.valueTags(error, {
    NoteTextInvalidError: () => NoteTextInvalidHttpError.make({}),
    NoteNotFoundError: () => NoteNotFoundHttpError.make({}),
  })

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
  Layer.provide([CreateNoteServiceLayer, DrizzleNoteViewsLayer]),
)
