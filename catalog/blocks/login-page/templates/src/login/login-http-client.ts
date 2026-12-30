import { Effect, Layer, Schema } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import { Atom, AtomRegistry } from "effect/reactivity"
import { UiAtom } from "effect/ui"

const isLoginRequired = Atom.make(false).pipe(Atom.keepAlive)

export const LoginRequired = UiAtom.share(isLoginRequired, { name: "LoginRequired", schema: Schema.Boolean })

export const LoginHttpClientLayerNoDeps = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient
    const registry = yield* AtomRegistry.AtomRegistry

    return HttpClient.tap(client, ({ status }) =>
      status === 401 ? Effect.sync(() => registry.set(isLoginRequired, true)) : Effect.void,
    )
  }),
)

export const LoginHttpClientLayer = LoginHttpClientLayerNoDeps.pipe(
  Layer.provide(FetchHttpClient.layer),
  Layer.provideMerge(AtomRegistry.layer),
)
