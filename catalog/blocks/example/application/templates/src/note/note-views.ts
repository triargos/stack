import type { Note } from "@repo/domain/note"
import { Context, type Effect } from "effect"

export class NoteViews extends Context.Service<
  NoteViews,
  {
    /** Every note, newest first. */
    readonly listNotes: Effect.Effect<ReadonlyArray<Note>>
  }
>()("@repo/application/note/note-views/NoteViews") {}
