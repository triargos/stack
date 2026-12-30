import { Context, Effect, Layer, PubSub } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"

/** Every request that the server refused because it needs a login. */
export class RefusedRequests extends Context.Service<RefusedRequests>()(
  "{{stack:packageName}}/login/login-http-client/RefusedRequests",
  { make: PubSub.unbounded<void>() },
) {}

const RefusedRequestsLayer = Layer.effect(RefusedRequests, RefusedRequests.make)

export const LoginHttpClientLayerNoDeps = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient
    const refusedRequests = yield* RefusedRequests

    return HttpClient.tap(client, ({ status }) =>
      status === 401 ? PubSub.publish(refusedRequests, undefined) : Effect.void,
    )
  }),
).pipe(Layer.provideMerge(RefusedRequestsLayer))

export const LoginHttpClientLayer = LoginHttpClientLayerNoDeps.pipe(Layer.provide(FetchHttpClient.layer))
