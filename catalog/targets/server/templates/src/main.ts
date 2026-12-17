import { NodeHttpServer, NodeRuntime } from "@effect/platform-node"
import { Api } from "@repo/contract"
import { Db } from "@repo/db"
import { Config, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
// @effect-diagnostics-next-line nodeBuiltinImport:off -- NodeHttpServer takes the node:http server factory; it has no layer that builds one.
import { createServer } from "node:http"
import { HealthController } from "./health-controller.ts"
import { DevIdentity } from "./identity/dev-identity.ts"

const Controllers = Layer.mergeAll(HealthController)

const ApiRoutes = HttpApiBuilder.layer(Api).pipe(
  Layer.provide(Controllers),
  Layer.provide(DevIdentity),
  Layer.provide(Db.layer),
)

const HttpServer = HttpRouter.serve(ApiRoutes).pipe(
  Layer.provide(
    NodeHttpServer.layerConfig(createServer, {
      port: Config.Port("PORT").pipe(Config.withDefault(3000)),
    }),
  ),
)

Layer.launch(HttpServer).pipe(NodeRuntime.runMain)
