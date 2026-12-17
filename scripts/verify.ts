import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { buildCatalogDocument, catalogDocumentPath } from "./catalog-document.ts"
import { serveCatalog } from "./verify/catalog-server.ts"
import { Postgres } from "./verify/postgres.ts"
import { runScenario } from "./verify/scenario.ts"
import { scenarios } from "./verify/scenarios.ts"
import { VerifyRun } from "./verify/verify-run.ts"

const runScenarios = Effect.gen(function* () {
  const run = yield* VerifyRun
  yield* Console.log(`catalog ${run.catalogUrl}\nlog ${run.logPath}\n`)
  const results = yield* Effect.forEach(scenarios, runScenario)
  const failed = results.filter((result) => !result.passed).map((result) => result.scenario)
  yield* Console.log(
    failed.length === 0
      ? `\nPASS all ${results.length} scenarios`
      : `\nFAIL ${failed.length} of ${results.length} scenarios: ${failed.join(", ")}`,
  )
  return failed.length === 0
})

const verify = Effect.gen(function* () {
  yield* buildCatalogDocument
  const catalogUrl = yield* serveCatalog(catalogDocumentPath)
  const passed = yield* runScenarios.pipe(
    Effect.provide(
      Layer.mergeAll(
        Postgres.layer.pipe(Layer.provideMerge(VerifyRun.layer(catalogUrl))),
        FetchHttpClient.layer,
      ),
    ),
  )
  if (!passed) yield* Effect.sync(() => (process.exitCode = 1))
}).pipe(Effect.scoped)

verify.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain)
