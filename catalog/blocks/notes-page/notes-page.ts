import * as Catalog from "@stack-effect/author"
import { Server } from "../../targets/server/server.ts"
import { copyTemplates } from "../../templates.ts"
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
    Catalog.typescript(Catalog.targetPath("src/routes.ts")).objectField({
      target: "AppRoute",
      call: "Route.union",
      field: "Notes",
      value: 'Route.make("/notes")',
    }),
    Catalog.typescript(Catalog.targetPath("src/app.ts"), {
      from: "./pages/notes-page.ts",
      named: ["NotesPage"],
    }).objectField({
      target: "App",
      call: "AppRoute.match",
      field: "Notes",
      value: "() => NotesPage(h, {})",
    }),
    Catalog.packageJson().script("test", "vitest run"),
    Catalog.packageJson().devDependency("@effect/vitest", "4.2.2"),
    Catalog.packageJson().devDependency("vitest", "5.1.2"),
  ],
})
