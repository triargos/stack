import { NodeHttpServer } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Api } from "@repo/contract"
import { Effect, Layer } from "effect"
import { HttpApiTest } from "effect/http-api"
import { HealthController } from "../src/health-controller.ts"

const HealthTest = Layer.merge(HealthController, NodeHttpServer.layerHttpServices)

layer(HealthTest)("HealthController", (it) => {
  it.effect("GET /health answers ok", () =>
    Effect.gen(function* () {
      const client = yield* HttpApiTest.groups(Api, ["health"])
      const health = yield* client.health.getHealth()
      assert.deepStrictEqual(health, { status: "ok" })
    }),
  )
})
