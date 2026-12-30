import { NodeHttpClient, NodeSocketServer } from "@effect/platform-node"
import { Console, Effect, FileSystem, Predicate, Schedule } from "effect"
import { HttpClient } from "effect/http"
import { startPostgres, startProxy } from "./compose.ts"
import { drop, migrate, prepareDatabase } from "./database.ts"
import { environment } from "./environment.ts"
import { app } from "./names.ts"
import { baseUrl, register, rootCa, unregister } from "./proxy.ts"
import { checked, DevError, holdStage, repoRoot } from "./stage.ts"

const freePort = Effect.gen(function* () {
  const server = yield* NodeSocketServer.make({ host: "127.0.0.1", port: 0 })

  if (Predicate.isTagged(server.address, "UnixPathAddress")) {
    return yield* DevError.make({ message: "Expected a TCP port for the app" })
  }

  return server.address.port
}).pipe(Effect.scoped)

const server = Effect.fn("server")(function* (port: number) {
  yield* checked("node", ["--watch", "src/main.ts"], {
    cwd: `${repoRoot}/apps/server`,
    env: { ...(yield* environment), PORT: String(port) },
  })
})

const webDirectory = `${repoRoot}/apps/web`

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
const trustingTheProxy = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const ca = yield* fs.readFileString(rootCa)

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

const announce = Effect.gen(function* () {
  const client = yield* Effect.map(trustingTheProxy, HttpClient.filterStatusOk)
  const url = yield* baseUrl
  const health = `${url}/api/health`
  yield* client.get(health).pipe(
    Effect.timeout("5 seconds"),
    Effect.retry({ schedule: Schedule.spaced("1 second") }),
    Effect.timeoutOrElse({
      duration: healthTimeout,
      orElse: () =>
        Effect.fail(DevError.make({ message: `${health} did not answer within ${healthTimeout}` })),
    }),
  )
  yield* Console.log(`${app} answers at ${url}`)
})

export const start = Effect.gen(function* () {
  yield* holdStage
  const fs = yield* FileSystem.FileSystem
  const hasWeb = yield* fs.exists(webDirectory)
  const serverPort = yield* freePort
  const webPort = hasWeb ? yield* freePort : serverPort
  yield* Effect.all([startPostgres, startProxy], { concurrency: 1 })
  yield* register({ server: serverPort, web: webPort })
  yield* prepareDatabase
  yield* migrate
  yield* Effect.raceAllFirst([
    server(serverPort),
    hasWeb ? web(webPort) : Effect.never,
    Effect.andThen(announce, Effect.never),
  ])
}).pipe(Effect.scoped)

export const down = Effect.gen(function* () {
  yield* holdStage
  yield* startPostgres
  yield* drop
  yield* unregister
  yield* Console.log("Removed this checkout's database and route; the machine's services keep running.")
}).pipe(Effect.scoped)
