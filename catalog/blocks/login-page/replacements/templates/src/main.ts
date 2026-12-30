import { BrowserRuntime } from "@effect/platform-browser"
import { Effect, Layer } from "effect"
import { Router } from "effect/ui"
import { BrowserHost, BrowserRouter } from "effect/ui/html"
import { LoginHttpClientLayer } from "./login/login-http-client.ts"
import { Session } from "./login/session.ts"
import { AppRoute } from "./routes.ts"

const Mounted = Effect.fromNullishOr(document.getElementById("app")).pipe(
  Effect.map((container) => BrowserHost.mount(Session, Router.props(AppRoute), container)),
  Layer.unwrap,
)

const Platform = Layer.mergeAll(BrowserRouter.layer({ routes: AppRoute }), LoginHttpClientLayer)

Layer.launch(Mounted.pipe(Layer.provide(Platform))).pipe(BrowserRuntime.runMain)
