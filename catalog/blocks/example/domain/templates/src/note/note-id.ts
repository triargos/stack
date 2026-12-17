import { Schema } from "effect"

export const NoteId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("NoteId"))

export type NoteId = typeof NoteId.Type
