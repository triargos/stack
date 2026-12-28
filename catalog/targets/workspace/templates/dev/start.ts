import { NodeHttpClient, NodeSocketServer } from "@effect/platform-node"
import { Console, Effect, FileSystem, Predicate, Schedule } from "effect"
import { HttpClient } from "effect/http"
import { httpsProxy, postgres } from "./compose.ts"
import { databaseUrl, drop, prepareDatabase } from "./database.ts"
import { appEnvironment, forget, remember, remembered, type Environment } from "./environment.ts"
import { app } from "./names.ts"
import { hostname, register, rootCa, unregister } from "./proxy.ts"
import { checked, DevError, holdStage, repoRoot } from "./stage.ts"

/** A loopback port no one listens on: the app's, behind the proxy, drawn again at every start. */
const freePort = Effect.gen(function* () {
  const server = yield* NodeSocketServer.make({ host: "127.0.0.1", port: 0 })

  if (Predicate.isTagged(server.address, "UnixPathAddress")) {
    return yield* DevError.make({ message: "Expected a TCP port for the app" })
  }

  return server.address.port
}).pipe(Effect.scoped)

const server = Effect.fn("server")(function* (environment: Environment, port: number) {
  yield* checked("node", ["--watch", "src/main.ts"], {
    cwd: `${repoRoot}/apps/server`,
    env: { ...(yield* appEnvironment(environment)), PORT: String(port) },
  })
})

const webDirectory = `${repoRoot}/apps/web`

/** Vite, which reloads the page on every edit. */
const web = (port: number) =>
  checked(
    `${webDirectory}/node_modules/.bin/vite`,
    ["--host", "127.0.0.1", "--port", String(port), "--strictPort", "--logLevel", "warn"],
    { cwd: webDirectory },
  )

const healthTimeout = "3 minutes"

/**
 * An HTTP client for this process's own requests to the app's host: it trusts the proxy's CA, and it reaches every
 * `*.localhost` name on loopback, as browsers and curl do. Node asks the system's resolver, which knows those names on
 * macOS and with systemd's, but not on every Linux.
 */
const trustingTheProxy = Effect.fn("trustingTheProxy")(function* (environment: Environment) {
  const fs = yield* FileSystem.FileSystem
  const ca = yield* fs.readFileString(environment.NODE_EXTRA_CA_CERTS)

  const dispatcher = yield* NodeHttpClient.makeDispatcherOptions({
    connect: {
      ca,
      lookup: (_hostname, options, callback) =>
        options.all === true
          ? callback(null, [{ address: "127.0.0.1", family: 4 }])
          : callback(null, "127.0.0.1", 4),
    },
  })

  return yield* NodeHttpClient.makeUndici.pipe(Effect.provideService(NodeHttpClient.Dispatcher, dispatcher))
})

/** Waits until the app's `/api/health` answers over HTTPS through the proxy, then says so. */
const announce = Effect.fn("announce")(function* (environment: Environment) {
  const client = yield* Effect.map(trustingTheProxy(environment), HttpClient.filterStatusOk)
  const url = `${environment.BASE_URL}/api/health`
  yield* client.get(url).pipe(
    Effect.timeout("5 seconds"),
    Effect.retry({ schedule: Schedule.spaced("1 second") }),
    Effect.timeoutOrElse({
      duration: healthTimeout,
      orElse: () => Effect.fail(DevError.make({ message: `${url} did not answer within ${healthTimeout}` })),
    }),
  )
  yield* Console.log(`${app} answers at ${environment.BASE_URL}`)
})

/**
 * Starts the machine's PostgreSQL and HTTPS proxy when they are not running, creates and migrates this checkout's
 * database, routes its host to the app, and runs the server in watch mode, with Vite for the web app when there is
 * one, until interrupted.
 */
export const start = Effect.gen(function* () {
  yield* holdStage
  const { address, password } = yield* postgres
  const host = yield* hostname

  const environment = {
    APP_ENVIRONMENT: "development",
    DATABASE_URL: databaseUrl(address, password),
    BASE_URL: `https://${host}`,
    NODE_EXTRA_CA_CERTS: rootCa,
  }

  yield* remember(environment)
  const fs = yield* FileSystem.FileSystem
  const hasWeb = yield* fs.exists(webDirectory)
  const serverPort = yield* freePort
  const webPort = hasWeb ? yield* freePort : serverPort
  const proxy = yield* httpsProxy
  yield* register(proxy, host, { server: serverPort, web: webPort })
  yield* prepareDatabase(environment)
  yield* Effect.raceAllFirst([
    server(environment, serverPort),
    hasWeb ? web(webPort) : Effect.never,
    Effect.andThen(announce(environment), Effect.never),
  ])
}).pipe(Effect.scoped)

/** Removes what `pnpm dev` made for this checkout: its database, its route and its environment. */
export const down = Effect.gen(function* () {
  yield* holdStage

  if (!(yield* remembered)) {
    yield* Console.log("Nothing to remove: `pnpm dev` has not run in this checkout.")

    return
  }

  yield* postgres
  yield* drop
  yield* unregister
  yield* forget
  yield* Console.log("Removed this checkout's database and route; the machine's services keep running.")
}).pipe(Effect.scoped)
