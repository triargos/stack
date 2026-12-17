import { Result, Schema, String } from "effect"
import { NoteTextInvalidError } from "./note-error.ts"

const hasContent = (text: string) => String.isNonEmpty(String.trim(text))

/** The text of a note: not empty, and not only whitespace. */
export const NoteText = Schema.String.check(Schema.makeFilter(hasContent)).pipe(Schema.brand("NoteText"))

export type NoteText = typeof NoteText.Type

export const createNoteText = (text: string): Result.Result<NoteText, NoteTextInvalidError> =>
  Result.fromOption(NoteText.makeOption(text), () => NoteTextInvalidError.make({ text }))
