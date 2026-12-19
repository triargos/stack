import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, Layer, Schema } from "effect"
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

/** A failed scenario: the run's temp folder stays (`VerifyRun`), and the process exits 1. */
class ScenariosFailed extends Schema.TaggedError<ScenariosFailed>()("ScenariosFailed", {}) {}

const verify = Effect.gen(function* () {
  yield* buildCatalogDocument
  const catalogUrl = yield* serveCatalog(catalogDocumentPath)
  yield* runScenarios.pipe(
    Effect.flatMap((passed) => (passed ? Effect.void : new ScenariosFailed())),
    Effect.provide(
      Layer.mergeAll(
        Postgres.layer.pipe(Layer.provideMerge(VerifyRun.layer(catalogUrl))),
        FetchHttpClient.layer,
      ),
    ),
    Effect.catchTag("ScenariosFailed", () => Effect.sync(() => (process.exitCode = 1))),
  )
}).pipe(Effect.scoped)

verify.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain)
