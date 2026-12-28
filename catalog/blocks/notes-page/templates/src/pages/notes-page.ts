import { Api } from "@repo/contract/api"
import { Array, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ApiClient, ApiClientLayer } from "../api-client.ts"

export class ListNotes extends UiHttpApi.QueryService<ListNotes>()("notes/ListNotes", {
  api: Api,
  client: ApiClient,
  group: "notes",
  endpoint: "listNotes",
  staleTime: "1 minute",
}) {}

export class CreateNote extends UiHttpApi.CommandService<CreateNote>()("notes/CreateNote", {
  api: Api,
  client: ApiClient,
  group: "notes",
  endpoint: "createNote",
  invalidates: () => [ListNotes],
}) {}

const NotesPageMessage = UiSchema.TaggedEnum({
  UpdatedText: { text: Schema.String },
  SubmittedNote: {},
  CreatedNote: {},
  FailedToCreateNote: { reason: Schema.String },
})

export const NotesPageNoDeps = Html.component({
  name: "NotesPage",
  model: Schema.Struct({ text: Schema.String, error: Schema.String }),
  message: NotesPageMessage,
  queries: { notes: { query: ListNotes, args: () => ({}) } },
}).make({
  init: () => ({ text: "", error: "" }),
  update: {
    UpdatedText: ($, { text }) => $.evolve({ text }),
    SubmittedNote: ($) =>
      $.evolve({ error: "" }).run(
        CreateNote.make({ payload: { text: $.model.text } }).pipe(
          Command.match({
            onSuccess: () => NotesPageMessage.CreatedNote(),
            onFailure: ({ message }) => NotesPageMessage.FailedToCreateNote({ reason: message }),
          }),
        ),
      ),
    CreatedNote: ($) => $.evolve({ text: "" }),
    FailedToCreateNote: ($, { reason }) => $.evolve({ error: reason }),
  },
  head: () => [Head.title("Notes")],
  view: (h, { text, error }) =>
    h.section(
      h.h1("Notes"),
      h.form.on("submit", NotesPageMessage.SubmittedNote()).children(
        h.label(
          "New note",
          h.input.value(text).on("input", ({ value }) => NotesPageMessage.UpdatedText({ text: value })),
        ),
        h.button.disabled(h.isRunning(CreateNote)).children("Create"),
        error !== "" && h.p.attr("role", "alert").children(error),
      ),
      AsyncResult.match(h.queries.notes, {
        onInitial: () => h.p("Loading notes…"),
        onFailure: () => h.p.attr("role", "alert").children("The notes couldn't be loaded."),
        onSuccess: ({ value: notes }) =>
          h.ul(Array.map(notes, (note) => h.li.key(note.noteId).children(note.text))),
      }),
    ),
})

export const NotesPage = NotesPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(ListNotes.layer, CreateNote.layer).pipe(Layer.provide(ApiClientLayer))),
)
