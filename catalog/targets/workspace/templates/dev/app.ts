import { isResolved } from "alchemy/Diff"
import * as Provider from "alchemy/Provider"
import { Resource } from "alchemy/Resource"
import { Console, Effect, Schedule } from "effect"
import { HttpClient } from "effect/http"

/** The app once it answers `healthPath`: its update prints the line `pnpm dev` users and agents wait for. */
export interface App extends Resource<
  "Dev.App",
  { readonly name: string; readonly url: string; readonly healthPath: string },
  { readonly url: string }
> {}

export const App = Resource<App>("Dev.App")

export const appProvider = Provider.effect(
  App,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient.pipe(Effect.map(HttpClient.filterStatusOk))

    return {
      // Every start: the app was restarted, so the line is printed again once it answers.
      diff: ({ news, output }) =>
        Effect.succeed(output !== undefined && isResolved(news) ? { action: "update" as const } : undefined),
      reconcile: Effect.fn("App.reconcile")(function* ({ news: { name, url, healthPath } }) {
        yield* client.get(`${url}${healthPath}`).pipe(
          Effect.timeout("10 seconds"),
          Effect.retry({
            schedule: Schedule.spaced("250 millis").pipe(Schedule.upTo({ duration: "2 minutes" })),
          }),
        )
        yield* Console.log(`${name} answers at ${url}`)

        return { url }
      }),
      delete: () => Effect.void,
    }
  }),
)
