import { Api } from "@repo/contract/api"
import { Array, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ApiClient, ApiClientLayer } from "../api-client.ts"
import { Alert, AlertDescription } from "../components/ui/alert.ts"
import { Button } from "../components/ui/button.ts"
import { Card, CardContent } from "../components/ui/card.ts"
import { Field, FieldLabel } from "../components/ui/field.ts"
import { Input } from "../components/ui/input.ts"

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
    h.section.class("mx-auto flex max-w-lg flex-col gap-6 px-4 py-12").children(
      h.h1.class("text-2xl font-semibold").children("Notes"),
      h.form
        .class("flex flex-col gap-4")
        .on("submit", NotesPageMessage.SubmittedNote())
        .children(
          Field(h).children(
            FieldLabel(h).attr("for", "new-note").children("New note"),
            Input(h, {
              props: { value: text },
              onUpdate: ({ value }) => NotesPageMessage.UpdatedText({ text: value }),
            }).attr("id", "new-note"),
          ),
          error !== "" && Alert(h, { variant: "destructive" }).children(AlertDescription(h).children(error)),
          Button(h, {
            class: "self-start",
            props: { type: "submit", disabled: h.isRunning(CreateNote) },
          }).children("Create"),
        ),
      AsyncResult.match(h.queries.notes, {
        onInitial: () => h.p.class("text-muted-foreground").children("Loading notes…"),
        onFailure: () =>
          Alert(h, { variant: "destructive" }).children(
            AlertDescription(h).children("The notes couldn't be loaded."),
          ),
        onSuccess: ({ value: notes }) =>
          notes.length > 0 &&
          Card(h).children(
            CardContent(h).children(
              h.ul
                .class("divide-y")
                .children(
                  Array.map(notes, (note) =>
                    h.li.class("py-2 first:pt-0 last:pb-0").key(note.noteId).children(note.text),
                  ),
                ),
            ),
          ),
      }),
    ),
})

export const NotesPage = NotesPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(ListNotes.layer, CreateNote.layer).pipe(Layer.provide(ApiClientLayer))),
)
