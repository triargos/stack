// This app's development stack: the one file in `dev/` that knows the app. Everything it builds on is the platform in
// `dev/platform/`, copied from elternportal (`dev/platform/UPSTREAM.md`).
import * as Alchemy from "alchemy"
import * as Command from "alchemy/Command"
import * as Output from "alchemy/Output"
import * as Random from "alchemy/Random"
import { Effect, Layer, Redacted, String } from "effect"
import { TerminalCapabilities } from "effect/cli"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import * as App from "./platform/app.ts"
import { Commands } from "./platform/commands.ts"
import { Database, databaseProvider, restore } from "./platform/database.ts"
import { dockerProviders } from "./platform/docker.ts"
import { HostPort, hostPortProvider } from "./platform/host-port.ts"
import { Postgres, PostgresDocker } from "./platform/postgres.ts"
import { rootCa } from "./platform/proxy.ts"
import { Route, routeProvider, worktreeHostname } from "./platform/route.ts"
import { attached, NotStartedError, repoRoot, stage } from "./platform/stage.ts"

/** The stack's name, the database's, and the app's in its URL and in the line `pnpm dev` prints once it answers. */
const appName = "{{stack:projectName}}"

const postgresUser = "postgres"

/** `value`, resolved only once `upstream` is: Alchemy orders resources by the data they read. */
const after = <A>(value: Output.Output<A>, upstream: Output.Output<unknown>) =>
  Output.all(value, upstream).pipe(Output.map(([resolved]) => resolved))

const migrate = (url: Redacted.Redacted) =>
  attached("pnpm", ["db:migrate"], { cwd: repoRoot, env: { DATABASE_URL: url } })

/** The running container that publishes the database's host port: the stage's Postgres. */
const postgresContainer = (url: Redacted.Redacted) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const port = new URL(Redacted.value(url)).port

    const found = yield* spawner.string(
      ChildProcess.make("docker", ["ps", "--quiet", "--filter", `publish=${port}`], {
        forceKillAfter: "5 seconds",
      }),
    )

    const container = String.trim(found)

    if (container === "") {
      return yield* NotStartedError.make({ stage, reason: "its Postgres container does not run" })
    }

    return container
  })

/** psql inside the stage's Postgres container, with a terminal when this one is a terminal. */
const psql = (url: Redacted.Redacted, args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const container = yield* postgresContainer(url)
    const { canPrompt } = yield* TerminalCapabilities.TerminalCapabilities
    const terminal = canPrompt ? ["--interactive", "--tty"] : ["--interactive"]

    return yield* attached("docker", [
      "exec",
      ...terminal,
      container,
      "psql",
      "--username",
      postgresUser,
      "--dbname",
      appName,
      ...args,
    ])
  })

const DatabaseCommands = Commands(Database, "stack", {
  psql: {
    description: "psql on the app's database",
    passthrough: { to: "psql" },
    examples: [{ command: "pnpm dev psql -c '\\dt'", description: "the app's tables" }],
  },
  reset: { description: "Replace the app's database with an empty one and apply the migrations" },
})

const databaseCommands = DatabaseCommands.toLayer(({ output: { url } }) => ({
  psql: ({ args }) => psql(url, args),
  reset: () => restore(url, "template1").pipe(Effect.andThen(migrate(url))),
}))

const providers = Layer.mergeAll(
  dockerProviders,
  hostPortProvider,
  routeProvider,
  databaseProvider,
  // Postgres's password.
  Random.RandomProvider(),
  Command.providers(),
  App.providers,
  databaseCommands,
)

export default Alchemy.Stack(
  appName,
  { providers, state: Alchemy.localState() },
  Effect.gen(function* () {
    const postgres = yield* Postgres
    const database = yield* Database("Database", { url: postgres.url })

    // Every start: drizzle applies only what is pending.
    const migrated = yield* Command.Exec("Migrate", {
      command: "pnpm db:migrate",
      cwd: repoRoot,
      env: { DATABASE_URL: database.url },
      memo: false,
    })

    const appPort = yield* HostPort("AppPort")
    // The app's only URL: HTTPS through the machine's proxy, which `pnpm dev` started before this stack.
    const route = yield* Route("AppRoute", { host: yield* worktreeHostname(appName), upstream: appPort.port })

    const env = {
      DATABASE_URL: after(database.url, migrated.hash),
      BASE_URL: route.url,
      // Node trusts the proxy's certificates: `pnpm dev run`, and the app calling itself.
      NODE_EXTRA_CA_CERTS: rootCa,
    }

    // Alchemy sets `PORT` and settles once the port accepts connections; `App` waits for `/health` through the proxy.
    const server = yield* Command.Dev("Server", {
      command: "node --watch src/main.ts",
      cwd: `${repoRoot}/apps/server`,
      port: appPort.port,
      env,
    })

    yield* App.App("Ready", { name: appName, healthPath: "/health", url: route.url, env, server: server.url })

    // What `pnpm dev describe` reads (`lastUrl`, platform/stage.ts).
    return { url: route.url }
    // @effect-diagnostics-next-line strictEffectProvide:off -- the stack is an entry point: Alchemy runs it as a program.
  }).pipe(Effect.provide(PostgresDocker({ version: 18, database: appName }))),
)
