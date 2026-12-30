import { layer } from "@effect/vitest"
import { NoteTextInvalidHttpError } from "@repo/contract/note-http-errors"
import { NoteView } from "@repo/contract/note-view"
import { DateTime, Effect, Layer, Ref, Schema } from "effect"
import { HttpApiClientError } from "effect/http-api"
import { Component } from "effect/ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { CreateNote, ListNotes, NotesPageNoDeps } from "../src/pages/notes-page.ts"

const milk = Schema.decodeEffect(NoteView)({
  noteId: "0198c0de-0000-7000-8000-000000000001",
  text: "Buy milk",
  createdBy: "alice",
  createdAt: DateTime.makeUnsafe("2026-03-01T10:00:00.000Z"),
}).pipe(Effect.orDie)

const textInput = HtmlLocator.role("textbox", { name: "New note" })

layer(TestHost.layer())("NotesPage", (it) => {
  it.effect("lists the note it creates and empties the input", () =>
    Effect.gen(function* () {
      const notes = yield* Ref.make<ReadonlyArray<NoteView>>([])

      const NotesPage = NotesPageNoDeps.pipe(
        Component.provide(
          Layer.mergeAll(
            ListNotes.toLayer(() => Ref.get(notes)),
            CreateNote.toLayer(() => Effect.tap(milk, (note) => Ref.set(notes, [note]))),
          ),
        ),
      )

      const play = yield* HtmlPlay.make(NotesPage, {})
      yield* play.type(textInput, "Buy milk")
      yield* play.click("Create")

      yield* play.expect(HtmlLocator.role("listitem")).toHaveText("Buy milk")
      yield* play.expect(textInput).toHaveValue("")
    }),
  )

  it.effect("says why the server refused a note and keeps its text", () =>
    Effect.gen(function* () {
      const NotesPage = NotesPageNoDeps.pipe(
        Component.provide(
          Layer.mergeAll(
            ListNotes.toLayer(() => Effect.succeed([])),
            CreateNote.toLayer(() => NoteTextInvalidHttpError.make({})),
          ),
        ),
      )

      const play = yield* HtmlPlay.make(NotesPage, {})
      yield* play.type(textInput, "   ")
      yield* play.click("Create")

      yield* play
        .expect(HtmlLocator.role("alert"))
        .toHaveText("The note is empty and cannot be saved. Please write some text first.")
      yield* play.expect(textInput).toHaveValue("   ")
    }),
  )

  it.effect("says that the server failed, without its internals", () =>
    Effect.gen(function* () {
      const failure = HttpApiClientError.HttpApiClientError.make({ kind: "StatusCodeError", status: 500 })

      const NotesPage = NotesPageNoDeps.pipe(
        Component.provide(
          Layer.mergeAll(
            ListNotes.toLayer(() => Effect.succeed([])),
            CreateNote.toLayer(() => Effect.fail(failure)),
          ),
        ),
      )

      const play = yield* HtmlPlay.make(NotesPage, {})
      yield* play.click("Create")

      yield* play
        .expect(HtmlLocator.role("alert"))
        .toHaveText(
          "The server did not answer as expected, and this could not be completed. Please try again in a moment.",
        )
    }),
  )
})
