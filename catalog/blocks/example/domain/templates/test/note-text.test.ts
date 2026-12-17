import { assert, describe, it } from "@effect/vitest"
import { Result } from "effect"
import { NoteTextInvalidError } from "../src/note/note-error.ts"
import { createNoteText, NoteText } from "../src/note/note-text.ts"

describe("createNoteText", () => {
  it("accepts text with content", () => {
    assert.deepStrictEqual(createNoteText("Buy milk"), Result.succeed(NoteText.make("Buy milk")))
  })

  it("refuses empty text", () => {
    assert.deepStrictEqual(createNoteText(""), Result.fail(NoteTextInvalidError.make({ text: "" })))
  })

  it("refuses text that is only whitespace", () => {
    assert.deepStrictEqual(createNoteText(" \n\t"), Result.fail(NoteTextInvalidError.make({ text: " \n\t" })))
  })
})
