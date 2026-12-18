import * as Alchemy from "alchemy"
import * as Command from "alchemy/Command"
import type { InputProps } from "alchemy/Input"
import * as Output from "alchemy/Output"
import * as Random from "alchemy/Random"
import { Effect, Layer } from "effect"
import { App, appProvider } from "./app.ts"
import { dockerProviders } from "./container.ts"
import { HostPort, hostPortProvider } from "./host-port.ts"
import { postgres } from "./postgres.ts"
import { appName, repoRoot, type StageOutput } from "./stage.ts"

/** `value`, resolved only once every one of `upstreams` is: Alchemy orders resources by the data they read. */
const after = <A>(value: Output.Output<A>, ...upstreams: ReadonlyArray<Output.Output<unknown>>) =>
  Output.all(value, Output.all(...upstreams)).pipe(Output.map(([resolved]) => resolved))

const providers = Layer.mergeAll(
  dockerProviders,
  Random.RandomProvider(),
  Command.providers(),
  hostPortProvider,
  appProvider,
)

export default Alchemy.Stack(
  appName,
  { providers, state: Alchemy.localState() },
  Effect.gen(function* () {
    const database = yield* postgres

    const migrations = yield* Command.Exec("Migrations", {
      command: "pnpm db:migrate",
      cwd: repoRoot,
      env: { DATABASE_URL: database.url },
      // Every start: drizzle applies only what is pending.
      memo: false,
    })

    const port = yield* HostPort("AppPort")

    const env = {
      DATABASE_URL: after(database.url, migrations.hash),
      PORT: port.port.pipe(Output.map(String)),
    }

    const server = yield* Command.Dev("Server", {
      command: "node --watch src/main.ts",
      cwd: `${repoRoot}/apps/server`,
      port: port.port,
      env,
    })

    const app = yield* App("App", {
      name: appName,
      url: after(port.port, server.url).pipe(Output.map((number) => `http://localhost:${number}`)),
      healthPath: "/health",
    })

    const output: InputProps<StageOutput> = { url: app.url, env, postgres: { container: database.container } }

    return output
  }),
)
