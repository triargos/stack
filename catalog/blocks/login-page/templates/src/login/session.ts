import { CurrentUserView } from "@repo/contract/session"
import { Effect, Option, Schema } from "effect"
import { Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ApiClient } from "../api-client.ts"
import { App } from "../app.ts"
import { AppRoute } from "../routes.ts"
import { CurrentUser } from "./current-user.ts"
import { LoginRequired } from "./login-http-client.ts"
import { LoginPage } from "./login-page.ts"
import { findRedirectTo } from "./oauth-login.ts"

export const getSessionProps = Effect.all(
  {
    route: Router.currentRoute(AppRoute),
    rememberedRedirectTo: findRedirectTo,
    user: ApiClient.make.pipe(
      Effect.flatMap((api) => api.session.getCurrentUser()),
      Effect.option,
    ),
  },
  { concurrency: 1 },
)

const SessionMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } })

/** The app for who is logged in, and the login page at the same URL for who is not. */
export const Session = Html.component({
  name: "Session",
  props: Schema.Struct({
    route: AppRoute,
    user: Schema.Option(CurrentUserView),
    /** The page that led to a login at a provider. */
    rememberedRedirectTo: Schema.optional(Schema.String),
  }),
  model: AppRoute,
  message: SessionMessage,
  reads: { loginRequired: LoginRequired },
}).make({
  init: ($) => $.props.route,
  update: { ChangedRoute: (_, { route }) => route },
  // A session can end on another page than the one it was loaded with.
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model, (route) => SessionMessage.ChangedRoute({ route })),
  ],
  view: (h, route) => {
    const { user, rememberedRedirectTo } = h.props

    const code = AppRoute.guards.Login(route) ? route.search.code : undefined

    const callback = AppRoute.guards.OAuthLogin(route) ? { ...route.params, ...route.search } : undefined

    if (h.reads.loginRequired || callback !== undefined || Option.isNone(user)) {
      const pageBeforeLogin = AppRoute.guards.Login(route) ? route.search.redirectTo : AppRoute.print(route)

      const redirectTo = callback === undefined ? pageBeforeLogin : rememberedRedirectTo

      const email = Option.isSome(user) ? user.value.email : undefined

      return h.main(LoginPage(h, { props: { code, callback, email, redirectTo } }))
    }

    return CurrentUser(h, { props: { user: user.value }, view: () => App(h, { props: { route } }) })
  },
})
