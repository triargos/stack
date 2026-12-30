import { BrowserRuntime } from "@effect/platform-browser"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { Router } from "effect/ui"
import { BrowserHost, BrowserRouter } from "effect/ui/html"
import { App } from "./app.ts"
import { AppRoute } from "./routes.ts"

const Mounted = Effect.fromNullishOr(document.getElementById("app")).pipe(
  Effect.map((container) => BrowserHost.mount(App, Router.props(AppRoute), container)),
  Layer.unwrap,
)

const Platform = Layer.mergeAll(BrowserRouter.layer({ routes: AppRoute }), FetchHttpClient.layer)

Layer.launch(Mounted.pipe(Layer.provide(Platform))).pipe(BrowserRuntime.runMain)
