import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect } from "effect"
import { buildCatalogDocument, catalogDocumentPath } from "./catalog-document.ts"

const build = Effect.gen(function* () {
  const document = yield* buildCatalogDocument
  yield* Console.log(
    `${catalogDocumentPath}: ${document.targets.length} targets, ${document.modules.length} modules`,
  )
})

build.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain)
