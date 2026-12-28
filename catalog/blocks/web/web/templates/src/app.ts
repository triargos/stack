import { Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Schema } from "effect"
import { AppRoute } from "./routes.ts"

const AppMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } })

/** The root: it follows the URL and shows the route's page. */
export const App = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute }),
  model: AppRoute,
  message: AppMessage,
}).make({
  init: ($) => $.props.route,
  update: { ChangedRoute: (_, { route }) => route },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model, (route) => AppMessage.ChangedRoute({ route })),
  ],
  head: () => [Head.titleTemplate((title) => `${title} · {{stack:projectName}}`)],
  view: (h, currentRoute) =>
    h.main(
      AppRoute.match(currentRoute, {
        Index: () => h.h1("{{stack:projectName}}"),
        NotFound: () => h.h1("Page not found"),
      }),
    ),
})
