import type { NoteView } from "@repo/contract/note-view"
import type { NoteId, NoteNotFoundError } from "@repo/domain/note"
import { Context, type Effect } from "effect"

export class NoteViews extends Context.Service<
  NoteViews,
  {
    getNoteById(input: { readonly noteId: NoteId }): Effect.Effect<NoteView, NoteNotFoundError>
    readonly listNotes: Effect.Effect<ReadonlyArray<NoteView>>
  }
>()("@repo/modules/note/view/note-views/NoteViews") {}
