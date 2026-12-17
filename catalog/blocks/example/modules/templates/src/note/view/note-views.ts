import type { NoteView } from "@repo/contract/note-view"
import type { NoteId, NoteNotFoundError } from "@repo/domain/note"
import { Context, type Effect } from "effect"

/** What clients read: `NoteView`, straight from storage. */
export class NoteViews extends Context.Service<
  NoteViews,
  {
    getNoteById(input: { readonly noteId: NoteId }): Effect.Effect<NoteView, NoteNotFoundError>
    /** Every note, newest first. */
    readonly listNotes: Effect.Effect<ReadonlyArray<NoteView>>
  }
>()("@repo/modules/note/view/note-views/NoteViews") {}
