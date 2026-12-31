import { Effect, Option } from "effect"
import { KeyValueStore } from "effect/persistence"
import { Command, Router } from "effect/ui"
import { AppRoute } from "../routes.ts"

/** Where a login at another service keeps the page that asked for it. */
export const PAGE_BEFORE_LOGIN = "page-before-login"

/** Loads the page that asked for the login. A full page load, so that nothing an earlier person saw is left in memory. */
export class RestartApp extends Command.Service<RestartApp>()("login/RestartApp", { args: {} }) {}

export const RestartAppLayer = RestartApp.toLayer(
  Effect.gen(function* () {
    const router = yield* Router.Router
    const tabStorage = yield* KeyValueStore.KeyValueStore

    return Effect.fnUntraced(function* () {
      const { route, url } = router.location()

      if (AppRoute.guards.OAuthLogin(route)) {
        const page = yield* tabStorage.get(PAGE_BEFORE_LOGIN).pipe(Effect.option)
        const href = page.pipe(Option.flatMap(Option.fromUndefinedOr), Option.getOrElse(AppRoute.Index.href))

        return yield* router.load(href)
      }

      return yield* router.load(AppRoute.guards.Login(route) ? AppRoute.Index.href() : url)
    })
  }),
)
