import { NodeHttpServer } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { HealthApi } from "@repo/contract/health"
import { Effect, Layer } from "effect"
import { HttpApi, HttpApiTest } from "effect/http-api"
import { HealthControllerLayer } from "../src/health-controller.ts"

// The health group alone: the app's Api also holds the groups blocks add, with middleware this test does not provide.
const HealthOnlyApi = HttpApi.make("api").add(HealthApi).prefix("/api")

const HealthTest = Layer.merge(HealthControllerLayer, NodeHttpServer.layerHttpServices)

layer(HealthTest)("HealthController", (it) => {
  it.effect("GET /api/health answers ok", () =>
    Effect.gen(function* () {
      const client = yield* HttpApiTest.groups(HealthOnlyApi, ["health"])
      const health = yield* client.health.getHealth()
      assert.deepStrictEqual(health, { status: "ok" })
    }),
  )
})
