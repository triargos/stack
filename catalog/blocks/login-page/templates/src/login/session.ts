import { CurrentUserView } from "@repo/contract/session"
import { Effect, Option, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ApiClient } from "../api-client.ts"
import { App } from "../app.ts"
import { AppRoute } from "../routes.ts"
import { CurrentUser } from "./current-user.ts"
import { LoginRequired } from "./login-http-client.ts"
import { LoginPage } from "./login-page.ts"

export const getSessionProps = Effect.all(
  {
    route: Router.currentRoute(AppRoute),
    user: ApiClient.make.pipe(
      Effect.flatMap((api) => api.session.getCurrentUser()),
      Effect.option,
    ),
  },
  { concurrency: 1 },
)

/** The app for who is logged in, and the login page at the same URL for who is not. */
export const Session = Html.component({
  name: "Session",
  props: Schema.Struct({ route: AppRoute, user: Schema.Option(CurrentUserView) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { loginRequired: LoginRequired },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { route, user } = h.props

    const code = AppRoute.guards.Login(route) ? route.search.code : undefined

    const callback = AppRoute.guards.OAuthLogin(route) ? { ...route.params, ...route.search } : undefined

    if (h.reads.loginRequired || callback !== undefined || Option.isNone(user)) {
      const email = Option.isSome(user) ? user.value.email : undefined

      return h.main(LoginPage(h, { props: { code, callback, email } }))
    }

    return CurrentUser(h, { props: { user: user.value }, view: () => App(h, { props: { route } }) })
  },
})
