import { buildEntry, type CatalogDocument } from "@stack-effect/author/Build"
import { Effect, FileSystem, Schema } from "effect"
import { fileURLToPath } from "node:url"

const entry = new URL("../catalog/catalog.ts", import.meta.url)

export const catalogDocumentPath = fileURLToPath(new URL("../dist/catalog.json", import.meta.url))

export class CatalogFileNotCreateOnlyError extends Schema.TaggedError<CatalogFileNotCreateOnlyError>()(
  "CatalogFileNotCreateOnlyError",
  { message: Schema.String },
) {}

type Definition = CatalogDocument["targets"][number] | CatalogDocument["modules"][number]

const fileContributionsNotCreateOnly = (definition: Definition) =>
  definition.contributions.flatMap((contribution) =>
    contribution._tag === "file" && contribution.createOnly !== true
      ? [`${"kind" in definition ? definition.kind : definition.id}: ${contribution.path}`]
      : [],
  )

/** Builds the catalog and writes it to `dist/catalog.json`. Refuses a file contribution that is not `createOnly`. */
export const buildCatalogDocument = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const { document, json } = yield* buildEntry(entry)
  const paths = [...document.targets, ...document.modules].flatMap(fileContributionsNotCreateOnly)
  if (paths.length > 0) {
    return yield* new CatalogFileNotCreateOnlyError({ message: `not createOnly: ${paths.join(", ")}` })
  }
  yield* fs.makeDirectory(fileURLToPath(new URL("../dist", import.meta.url)), { recursive: true })
  yield* fs.writeFileString(catalogDocumentPath, json)
  return document
})
