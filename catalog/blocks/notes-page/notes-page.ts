import * as Catalog from "@stack-effect/author"
import { Server } from "../../targets/server/server.ts"
import { addPage, copyTemplates } from "../../templates.ts"
import { Example } from "../example/example.ts"
import { Ui } from "../ui/ui.ts"
import { Web } from "../web/web.ts"

export const NotesPage = Catalog.module("notes-page", {
  title: "Notes page",
  description: "The web app's demo: a page at /notes that lists and creates the example block's notes",
  on: [Web],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(Example, { on: Server.named("") }),
    Catalog.requiresModule(Ui, { on: Web.named("") }),
  ],
  contributions: [
    copyTemplates("blocks/notes-page"),
    ...addPage({
      route: "Notes",
      url: 'Route.make("/notes")',
      name: "NotesPage",
      from: "./pages/notes-page.ts",
      view: "() => NotesPage(h, {})",
    }),
  ],
})
