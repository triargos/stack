import type { Note, NoteId, NoteNotFoundError } from "@repo/domain/note"
import { Context, type Effect } from "effect"

/** What clients read. The view is `Note` itself: the API shows every field it has, and `packages/contract` can only see domain types. */
export class NoteViews extends Context.Service<
  NoteViews,
  {
    getNoteById(input: { readonly noteId: NoteId }): Effect.Effect<Note, NoteNotFoundError>
    /** Every note, newest first. */
    readonly listNotes: Effect.Effect<ReadonlyArray<Note>>
  }
>()("@repo/application/note/view/note-views/NoteViews") {}
