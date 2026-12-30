import { Api } from "@repo/contract/api"
import { Array, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ApiClient, ApiClientLayer } from "../api-client.ts"
import { Alert, AlertDescription } from "../components/ui/alert.ts"
import { Button } from "../components/ui/button.ts"
import { Field, FieldError, FieldLabel, FieldPrimitive } from "../components/ui/field.ts"
import { Input } from "../components/ui/input.ts"
import { getErrorMessage } from "../error-message.ts"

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
  CreatedNote: { noteId: Schema.String },
  FailedToCreateNote: { reason: Schema.String },
})

export const NotesPageNoDeps = Html.component({
  name: "NotesPage",
  model: Schema.Struct({ text: Schema.String, error: Schema.String, justAdded: Schema.String }),
  message: NotesPageMessage,
  queries: { notes: { query: ListNotes, args: () => ({}) } },
}).make({
  init: () => ({ text: "", error: "", justAdded: "" }),
  update: {
    UpdatedText: ($, { text }) => $.evolve({ text }),
    SubmittedNote: ($) =>
      $.evolve({ error: "" }).run(
        CreateNote.make({ payload: { text: $.model.text } }).pipe(
          Command.match({
            onSuccess: ({ noteId }) => NotesPageMessage.CreatedNote({ noteId }),
            onFailure: (error) => NotesPageMessage.FailedToCreateNote({ reason: getErrorMessage(error) }),
          }),
        ),
      ),
    CreatedNote: ($, { noteId }) => $.evolve({ text: "", justAdded: noteId }),
    FailedToCreateNote: ($, { reason }) => $.evolve({ error: reason }),
  },
  head: () => [Head.title("Notes")],
  view: (h, { text, error, justAdded }) =>
    h.section.class("flex flex-col gap-6").children(
      h.header
        .class("flex flex-col gap-1")
        .children(
          h.h1("Notes"),
          h.p.class("text-muted-foreground").children("Write down what you want to keep."),
        ),
      h.form.on("submit", NotesPageMessage.SubmittedNote()).children(
        FieldPrimitive(h, {
          props: { invalid: error !== "" },
          view: (field) =>
            Field(h, { field }).children(
              FieldLabel(h, { field, class: "sr-only" }).children("New note"),
              h.div.class("flex gap-2").children(
                Input(h, {
                  element: field.control(h.input),
                  props: { value: text },
                  onUpdate: ({ value }) => NotesPageMessage.UpdatedText({ text: value }),
                }).attr("placeholder", "Write a note…"),
                Button(h, { props: { type: "submit", disabled: h.isRunning(CreateNote) } })
                  .attr("aria-busy", h.isRunning(CreateNote) ? "true" : undefined)
                  .children("Create"),
              ),
              FieldError(h, { field })?.children(error),
            ),
        }),
      ),
      AsyncResult.match(h.queries.notes, {
        onInitial: () =>
          h.div.children(
            h.p.class("sr-only").children("Loading notes…"),
            h.div
              .class("divide-y border-y")
              .attr("aria-hidden", "true")
              .children(
                Array.map(["w-1/3", "w-1/2", "w-1/4"], (width) =>
                  h.div
                    .key(width)
                    .class("flex h-11 items-center")
                    .children(h.div.class(`h-2.5 motion-safe:animate-pulse rounded-sm bg-muted ${width}`)),
                ),
              ),
          ),
        onFailure: () =>
          Alert(h, { variant: "destructive" }).children(
            AlertDescription(h).children(
              "Your notes could not be loaded. Please reload the page to try again.",
            ),
          ),
        onSuccess: ({ value: notes }) =>
          notes.length === 0
            ? h.p.class("text-muted-foreground").children("No notes yet.")
            : h.ul.class("stagger divide-y border-y").children(
                Array.map(notes, (note) =>
                  h.li
                    .class(note.noteId === justAdded ? "just-added py-3" : "py-3")
                    .key(note.noteId)
                    .children(note.text),
                ),
              ),
      }),
    ),
})

export const NotesPage = NotesPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(ListNotes.layer, CreateNote.layer).pipe(Layer.provide(ApiClientLayer))),
)
