import { Context, type Effect } from "effect"
import type { Note } from "./note.ts"

// A create has no state before, so the insert takes only the note after it.
export type InsertNoteInput = { readonly after: Note }

/** The write side's port: stores the notes the use cases create. */
export class NoteRepository extends Context.Service<
  NoteRepository,
  {
    insertNote(input: InsertNoteInput): Effect.Effect<void>
  }
>()("@repo/domain/note/note-repository/NoteRepository") {}
