import { BrowserRuntime } from "@effect/platform-browser"
import { Effect, Layer } from "effect"
import { Router } from "effect/ui"
import { BrowserHost, BrowserRouter } from "effect/ui/html"
import { App } from "./app.ts"
import { HttpClientLayer } from "./http-client.ts"
import { AppRoute } from "./routes.ts"

const Mounted = Effect.fromNullishOr(document.getElementById("app")).pipe(
  Effect.map((container) => BrowserHost.mount(App, Router.props(AppRoute), container)),
  Layer.unwrap,
)

const Platform = HttpClientLayer.pipe(Layer.provideMerge(BrowserRouter.layer({ routes: AppRoute })))

Layer.launch(Mounted.pipe(Layer.provide(Platform))).pipe(BrowserRuntime.runMain)
