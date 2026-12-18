import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api"
import { IdentityMiddleware } from "../identity.ts"
import { NoteNotFoundHttpError, NoteTextInvalidHttpError } from "./note-http-errors.ts"
import { NoteView } from "./note-view.ts"

export class NoteApi extends HttpApiGroup.make("notes")
  .add(
    HttpApiEndpoint.post("createNote", "/notes", {
      payload: Schema.Struct({ text: Schema.String }),
      success: NoteView.pipe(HttpApiSchema.status(201)),
      error: [
        NoteTextInvalidHttpError,
        NoteNotFoundHttpError, // read-back
      ],
    }),
    HttpApiEndpoint.get("listNotes", "/notes", {
      success: Schema.Array(NoteView),
    }),
  )
  .middleware(IdentityMiddleware) {}
