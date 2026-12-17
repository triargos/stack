import { Note, NoteId } from "@repo/domain/note"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api"
import { IdentityMiddleware } from "../identity-middleware.ts"
import { NoteTextInvalidHttpError } from "./note-http-errors.ts"

export class NoteApi extends HttpApiGroup.make("notes")
  .add(
    HttpApiEndpoint.post("createNote", "/notes", {
      payload: Schema.Struct({ text: Schema.String }),
      success: Schema.Struct({ id: NoteId }).pipe(HttpApiSchema.status(201)),
      error: NoteTextInvalidHttpError,
    }),
    HttpApiEndpoint.get("listNotes", "/notes", {
      success: Schema.Array(Note),
    }),
  )
  .middleware(IdentityMiddleware) {}
