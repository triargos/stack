import * as Catalog from "@stack-effect/author"
import { ApplicationPackage } from "../../targets/application/application.ts"
import { ContractPackage } from "../../targets/contract/contract.ts"
import { DbPackage } from "../../targets/db/db.ts"
import { DomainPackage } from "../../targets/domain/domain.ts"
import { Server } from "../../targets/server/server.ts"
import { copyTemplates } from "../../templates.ts"

/**
 * A block cannot edit a package's `src/index.ts` (no structured edit adds an export), so each layer
 * package exposes the block's files as the subpath `@repo/<layer>/note`.
 */
const noteExport = Catalog.packageJson().export("./note", "./src/note/index.ts")

/** The block brings the first tests to domain, application and db. */
const vitest = [
  Catalog.packageJson().script("test", "vitest run"),
  Catalog.packageJson().devDependency("@effect/vitest", "4.2.1"),
  Catalog.packageJson().devDependency("vite", "8.4.4"),
  Catalog.packageJson().devDependency("vitest", "5.1.2"),
]

const ExampleDomain = Catalog.module("example-domain", {
  title: "Example: domain",
  description: "Note, its branded id, and the rule that its text is not empty",
  visibility: "internal",
  on: [DomainPackage],
  supportedRuntimes: ["node"],
  contributions: [copyTemplates("blocks/example/domain"), noteExport, ...vitest],
})

const ExampleApplication = Catalog.module("example-application", {
  title: "Example: application",
  description: "The createNote use case, the NoteRepository port and the NoteViews list query",
  visibility: "internal",
  on: [ApplicationPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/example/application"),
    noteExport,
    ...vitest,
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
    noteExport,
    Catalog.typescript(Catalog.targetPath("src/api.ts"), {
      from: "./note/note-api.ts",
      named: ["NoteApi"],
    }).callArgument({ target: "Api", call: 'HttpApi.make("api").add', argument: "NoteApi" }),
  ],
})

const ExampleDb = Catalog.module("example-db", {
  title: "Example: db",
  description: "The note table, its migration, and the Drizzle repository and views",
  visibility: "internal",
  on: [DbPackage],
  supportedRuntimes: ["node"],
  contributions: [copyTemplates("blocks/example/db"), noteExport, ...vitest],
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
