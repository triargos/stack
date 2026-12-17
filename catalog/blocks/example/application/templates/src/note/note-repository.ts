import type { Note } from "@repo/domain/note"
import { Context, type Effect } from "effect"

export class NoteRepository extends Context.Service<
  NoteRepository,
  {
    insertNote(note: Note): Effect.Effect<void>
  }
>()("@repo/application/note/note-repository/NoteRepository") {}
