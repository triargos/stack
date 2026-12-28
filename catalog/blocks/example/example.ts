import * as Catalog from "@stack-effect/author"
import { ModulesPackage } from "../../targets/modules/modules.ts"
import { ContractPackage } from "../../targets/contract/contract.ts"
import { DbPackage } from "../../targets/db/db.ts"
import { DomainPackage } from "../../targets/domain/domain.ts"
import { Server } from "../../targets/server/server.ts"
import { copyTemplates } from "../../templates.ts"

const exportFile = (subpath: string, file: string) => Catalog.packageJson().export(subpath, file)

const vitest = [
  Catalog.packageJson().script("test", "vitest run"),
  Catalog.packageJson().devDependency("@effect/vitest", "4.2.2"),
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

const ExampleModules = Catalog.module("example-modules", {
  title: "Example: modules",
  description: "The createNote use case, the NoteViews port, and their Drizzle adapters",
  visibility: "internal",
  on: [ModulesPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/example/modules"),
    exportFile("./create-note-service", "./src/note/application/create-note-service.ts"),
    exportFile("./note-views", "./src/note/view/note-views.ts"),
    exportFile("./drizzle-note-views", "./src/note/infrastructure/drizzle-note-views.ts"),
    ...vitest,
    Catalog.packageJson().dependency("drizzle-orm", "1.0.0-rc.6"),
    Catalog.packageJson().dependency("effect", "4.2.2"),
  ],
})

const ExampleContract = Catalog.module("example-contract", {
  title: "Example: contract",
  description: "POST /api/notes and GET /api/notes, added to the app's Api",
  visibility: "internal",
  on: [ContractPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/example/contract"),
    exportFile("./note-http-errors", "./src/note/note-http-errors.ts"),
    exportFile("./note-view", "./src/note/note-view.ts"),
    Catalog.typescript(Catalog.targetPath("src/api.ts"), {
      from: "./note/note-api.ts",
      named: ["NoteApi"],
    }).callArgument({ target: "Api", call: 'HttpApi.make("api").add', argument: "NoteApi" }),
  ],
})

const ExampleDb = Catalog.module("example-db", {
  title: "Example: db",
  description:
    "The note table, its migration, and the tests of the tables, the typed errors and the migrator",
  visibility: "internal",
  on: [DbPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/example/db"),
    exportFile("./note-table", "./src/note-table.ts"),
    ...vitest,
    Catalog.typescript(Catalog.targetPath("src/schema.ts"), {
      from: "./note-table.ts",
      named: ["noteTable"],
    }).objectField({ target: "relations", call: "defineRelations", field: "note", value: "noteTable" }),
  ],
})

export const Example = Catalog.module("example", {
  title: "Example: notes",
  description: "One aggregate through every layer: POST /api/notes and GET /api/notes, with tests",
  on: [Server],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(ExampleDomain, { on: DomainPackage }),
    Catalog.requiresModule(ExampleModules, { on: ModulesPackage }),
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

export const exampleDefinitions = [ExampleDomain, ExampleModules, ExampleContract, ExampleDb, Example]
