import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import { Router } from "effect/ui"
import { AppRoute } from "../routes.ts"

/** A refused request loads the login page, and so drops everything this page still holds. */
export const LoginHttpClientLayerNoDeps = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient
    const router = yield* Router.Router

    const loadLoginPage = Effect.suspend(() => {
      const { route, url } = router.location()

      if (AppRoute.guards.Login(route)) {
        return Effect.void
      }

      return router.load(AppRoute.Login.href({ search: { returnTo: url } })).pipe(
        // The page is on its way out: an error would only flash.
        Effect.flatMap((outcome) => (outcome === "navigated" ? Effect.never : Effect.void)),
      )
    })

    return HttpClient.tap(client, ({ status }) => (status === 401 ? loadLoginPage : Effect.void))
  }),
)

export const LoginHttpClientLayer = LoginHttpClientLayerNoDeps.pipe(Layer.provide(FetchHttpClient.layer))
