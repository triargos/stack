import { NodeHttpServer, NodeRuntime } from "@effect/platform-node"
import { Api } from "@repo/contract/api"
import { AppEnvironmentLayerConfig } from "@repo/modules/app-environment"
import { Config, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
// @effect-diagnostics-next-line nodeBuiltinImport:off -- NodeHttpServer takes the node:http server factory; it has no layer that builds one.
import { createServer } from "node:http"
import { HealthControllerLayer } from "./health-controller.ts"
import { IdentityLayer } from "./identity.ts"
import { SecurityLayer } from "./security.ts"

const Controllers = Layer.mergeAll(HealthControllerLayer)

const ApiRoutes = HttpApiBuilder.layer(Api).pipe(Layer.provide(Controllers), Layer.provide(IdentityLayer))

const Routes = Layer.mergeAll(SecurityLayer, ApiRoutes)

const HttpServer = HttpRouter.serve(Routes).pipe(
  Layer.provide(AppEnvironmentLayerConfig),
  Layer.provide(
    NodeHttpServer.layerConfig(createServer, {
      port: Config.Port("PORT").pipe(Config.withDefault(3000)),
    }),
  ),
)

Layer.launch(HttpServer).pipe(NodeRuntime.runMain)
