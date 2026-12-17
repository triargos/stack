import * as Catalog from "@stack-effect/author"
import { ApplicationPackage } from "../../targets/application/application.ts"
import { ContractPackage } from "../../targets/contract/contract.ts"
import { DbPackage } from "../../targets/db/db.ts"
import { DomainPackage } from "../../targets/domain/domain.ts"
import { Server } from "../../targets/server/server.ts"
import { copyTemplates } from "../../templates.ts"

const exportFile = (subpath: string, file: string) => Catalog.packageJson().export(subpath, file)

/** The block brings the first tests to domain and application. */
const vitest = [
  Catalog.packageJson().script("test", "vitest run"),
  Catalog.packageJson().devDependency("@effect/vitest", "4.2.1"),
  Catalog.packageJson().devDependency("vite", "8.4.4"),
  Catalog.packageJson().devDependency("vitest", "5.1.2"),
]

const ExampleDomain = Catalog.module("example-domain", {
  title: "Example: domain",
  description: "Note, its branded id, the rule that its text is not empty, and the NoteRepository port",
  visibility: "internal",
  on: [DomainPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/example/domain"),
    exportFile("./note", "./src/note/index.ts"),
    ...vitest,
  ],
})

const ExampleApplication = Catalog.module("example-application", {
  title: "Example: application",
  description: "The createNote use case, the NoteViews port, and their Drizzle adapters",
  visibility: "internal",
  on: [ApplicationPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/example/application"),
    exportFile("./create-note-service", "./src/note/application/create-note-service.ts"),
    exportFile("./note-views", "./src/note/view/note-views.ts"),
    exportFile("./drizzle-note-views", "./src/note/infrastructure/drizzle-note-views.ts"),
    ...vitest,
    Catalog.packageJson().dependency("drizzle-orm", "1.0.0-rc.6"),
    Catalog.packageJson().dependency("effect", "4.2.1"),
  ],
})

const ExampleContract = Catalog.module("example-contract", {
  title: "Example: contract",
  description: "POST /notes and GET /notes, added to the app's Api",
  visibility: "internal",
  on: [ContractPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/example/contract"),
    exportFile("./note-http-errors", "./src/note/note-http-errors.ts"),
    Catalog.typescript(Catalog.targetPath("src/api.ts"), {
      from: "./note/note-api.ts",
      named: ["NoteApi"],
    }).callArgument({ target: "Api", call: 'HttpApi.make("api").add', argument: "NoteApi" }),
  ],
})

const ExampleDb = Catalog.module("example-db", {
  title: "Example: db",
  description: "The note table and its migration",
  visibility: "internal",
  on: [DbPackage],
  supportedRuntimes: ["node"],
  contributions: [copyTemplates("blocks/example/db"), exportFile("./note-table", "./src/note-table.ts")],
})

export const Example = Catalog.module("example", {
  title: "Example: notes",
  description: "One aggregate through every layer: POST /notes and GET /notes, with tests",
  on: [Server],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(ExampleDomain, { on: DomainPackage }),
    Catalog.requiresModule(ExampleApplication, { on: ApplicationPackage }),
    Catalog.requiresModule(ExampleContract, { on: ContractPackage }),
    Catalog.requiresModule(ExampleDb, { on: DbPackage }),
  ],
  contributions: [
    copyTemplates("blocks/example/server"),
    Catalog.mergeLayer(Catalog.targetPath("src/main.ts"), {
      into: "Controllers",
      from: "./note/note-controller.ts",
      name: "NoteController",
    }),
  ],
})

export const exampleDefinitions = [ExampleDomain, ExampleApplication, ExampleContract, ExampleDb, Example]
