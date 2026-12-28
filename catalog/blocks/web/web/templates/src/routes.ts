import { Route } from "effect/ui"

/** The pages by URL. Link to one with `AppRoute.<Page>.href()`; `/api` belongs to the server. */
export const AppRoute = Route.union({
  Index: Route.make("/"),
  NotFound: Route.make("/*"),
})
