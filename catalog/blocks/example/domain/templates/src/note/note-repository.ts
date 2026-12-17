import { Context, type Effect } from "effect"
import type { Note } from "./note.ts"

export type InsertNoteInput = { readonly after: Note }

export class NoteRepository extends Context.Service<
  NoteRepository,
  {
    insertNote(input: InsertNoteInput): Effect.Effect<void>
  }
>()("@repo/domain/note/note-repository/NoteRepository") {}
