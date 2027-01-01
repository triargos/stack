import { BrowserKeyValueStore, BrowserRuntime, BrowserStream } from "@effect/platform-browser"
import { Effect, Layer, Stream } from "effect"
import { BrowserHost, BrowserRouter } from "effect/ui/html"
import { LoginHttpClientLayer } from "./login/login-http-client.ts"
import { getSessionProps, Session } from "./login/session.ts"
import { AppRoute } from "./routes.ts"

const Mounted = Effect.fromNullishOr(document.getElementById("app")).pipe(
  Effect.map((container) => BrowserHost.mount(Session, getSessionProps, container)),
  Layer.unwrap,
)

/** Back can wake a page as it was left, with all that an earlier person saw. */
const ReloadOnWake = BrowserStream.fromEventListenerWindow("pageshow").pipe(
  Stream.filter(({ persisted }) => persisted),
  Stream.runForEach(() => Effect.sync(() => window.location.reload())),
  Effect.forkScoped,
  Layer.effectDiscard,
)

const Platform = Layer.mergeAll(
  // What is saved to restore outlives the page load of a logout, and Back would show it.
  BrowserRouter.layer({ routes: AppRoute, restore: false }),
  LoginHttpClientLayer,
  // Of this tab alone, for the way back from a login at another service.
  BrowserKeyValueStore.layerSessionStorage,
)

Layer.launch(Mounted.pipe(Layer.provide(Platform), Layer.merge(ReloadOnWake))).pipe(BrowserRuntime.runMain)
