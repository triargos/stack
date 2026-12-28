import { NodeHttpClient } from "@effect/platform-node"
import { Deferred, Duration, Effect, FileSystem, Path, Ref, String } from "effect"
import type { PlatformError } from "effect/PlatformError"
import { homedir } from "node:os"
import { notesPageRoundTripAt, trusting } from "./browser.ts"
import { notesRoundTripAt } from "./checks.ts"
import { runCommand, startCommand } from "./command.ts"
import { CheckFailedError, exitedZero, type Check, type GeneratedApp } from "./scenario.ts"
import { VerifyRun } from "./verify-run.ts"

const startupTimeout = Duration.minutes(3)

const stopTimeout = Duration.seconds(30)

const answersAt = /answers at (https:\/\/\S+)/

/** The machine's dev proxy state; its routes folder is `compose-routes/`, or `routes/` for the proxy before it. */
const proxyHome = `${homedir()}/.local/state/dev-proxy`

const routesFolders = [`${proxyHome}/compose-routes`, `${proxyHome}/routes`]

/** A failure in one step of the check, named by the step. */
const inStep =
  (step: string) =>
  <A, R>(effect: Effect.Effect<A, CheckFailedError | PlatformError, R>) =>
    Effect.mapError(
      effect,
      (error) =>
        new CheckFailedError({
          detail: `${step}: ${error._tag === "CheckFailedError" ? error.detail : error.message}`,
        }),
    )

const succeeded = (app: GeneratedApp, executable: string, args: ReadonlyArray<string>) =>
  runCommand(app.directory, executable, args).pipe(
    Effect.tap((result) => exitedZero(`${executable} ${args.join(" ")}`, result)),
    Effect.map((result) => String.trim(result.output)),
  )

/** The running containers of a Compose project: the machine's `dev-postgres` or `dev-proxy`. */
const projectContainers = (app: GeneratedApp, project: string) =>
  succeeded(app, "docker", ["ps", "--quiet", "--filter", `label=com.docker.compose.project=${project}`])

/** Whether the machine's PostgreSQL has a database of this name, asked inside its container. */
const databaseExists = (app: GeneratedApp, database: string) =>
  Effect.gen(function* () {
    const container = yield* projectContainers(app, "dev-postgres")
    const rows = yield* succeeded(app, "docker", [
      "exec",
      container,
      "psql",
      "--username",
      "postgres",
      "--no-align",
      "--tuples-only",
      "--command",
      `SELECT 1 FROM pg_database WHERE datname = '${database}'`,
    ])
    return rows === "1"
  })

/** The route files, in either routes folder, that route `host`. */
const routesOf = (host: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const files = yield* Effect.forEach(routesFolders, (folder) =>
      fs.readDirectory(folder).pipe(
        Effect.map((names) => names.map((name) => `${folder}/${name}`)),
        Effect.orElseSucceed((): ReadonlyArray<string> => []),
      ),
    )
    return yield* Effect.filter(files.flat(), (file) =>
      fs.readFileString(file).pipe(Effect.map((content) => content.startsWith(`${host} {`))),
    )
  })

/**
 * A branch of the run's own, so the app's host (`<branch>.<app>.localhost`) is one no other run or checkout routes:
 * the machine's proxy refuses a host that another route file claims. The branch needs a commit to have a name.
 */
const ownBranch = (app: GeneratedApp) =>
  Effect.gen(function* () {
    const run = yield* VerifyRun
    const path = yield* Path.Path
    const git = (...args: ReadonlyArray<string>) => succeeded(app, "git", args)
    yield* git("init", "--quiet", "--initial-branch", path.basename(run.directory))
    yield* git(
      "-c",
      "user.name=verify",
      "-c",
      "user.email=verify@localhost",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "verify",
    )
  })

/**
 * A certificate (PEM) of the proxy's CA: `root.crt`, which the app's environment names (`NODE_EXTRA_CA_CERTS`), or
 * `intermediate.crt` beside it, which signs the hosts' certificates and which the proxy sends along with them.
 */
const proxyCertificate = (app: GeneratedApp, name: "root.crt" | "intermediate.crt") =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const root = yield* succeeded(app, "pnpm", ["--silent", "dev", "run", "printenv", "NODE_EXTRA_CA_CERTS"])
    return yield* fs.readFileString(path.join(path.dirname(root), name))
  }).pipe(inStep("the proxy's CA"))

/**
 * A client that trusts the proxy's CA for this check's requests only. It reaches `*.localhost` on loopback, as `pnpm dev` does: not every Linux resolves it.
 */
const trustingTheProxy = (ca: string) =>
  NodeHttpClient.layerUndiciOptions({
    connect: {
      ca,
      lookup: (_hostname, options, callback) =>
        options.all === true
          ? callback(null, [{ address: "127.0.0.1", family: 4 }])
          : callback(null, "127.0.0.1", 4),
    },
  })

/**
 * Starts `pnpm dev` until the scope closes and waits for its `answers at <url>` line. Its stdout is a pipe from Node,
 * which is a socket: as an agent's shell tool gives it. Stopping sends SIGINT, as Ctrl-C in a terminal does.
 */
const startDev = (app: GeneratedApp) =>
  Effect.gen(function* () {
    const output = yield* Ref.make("")
    const answered = yield* Deferred.make<string>()
    const onOutput = (text: string) =>
      Ref.updateAndGet(output, (seen) => seen + text).pipe(
        Effect.flatMap((seen) => {
          const url = answersAt.exec(seen)?.[1]
          return url === undefined ? Effect.void : Deferred.succeed(answered, url)
        }),
      )
    const dev = yield* startCommand(app.directory, "pnpm", ["dev"], {}, onOutput)
    const stop = dev.kill({ killSignal: "SIGINT", forceKillAfter: stopTimeout }).pipe(
      Effect.andThen(dev.exitStatus),
      Effect.flatMap((status) =>
        status._tag === "Signaled" && status.signal === "SIGKILL"
          ? new CheckFailedError({ detail: `still running ${Duration.format(stopTimeout)} after SIGINT` })
          : Effect.void,
      ),
    )
    yield* Effect.addFinalizer(() => Effect.ignore(stop))
    const exited = dev.exitCode.pipe(
      Effect.flatMap((code) => new CheckFailedError({ detail: `pnpm dev exited ${code} before answering` })),
    )
    const url = yield* Effect.raceFirst(Deferred.await(answered), exited).pipe(
      Effect.timeoutOrElse({
        duration: startupTimeout,
        orElse: () =>
          new CheckFailedError({ detail: `no "answers at" line within ${Duration.format(startupTimeout)}` }),
      }),
    )
    return { url, stop }
  })

/**
 * Removes what the run made on the machine, after `pnpm dev` stopped: the checkout's database and route, and the
 * machine's PostgreSQL and proxy when they ran only because of this run. A proxy or PostgreSQL that ran before stays.
 */
const cleanUpAfter = (app: GeneratedApp) =>
  Effect.gen(function* () {
    const postgresBefore = yield* projectContainers(app, "dev-postgres")
    const proxyBefore = yield* projectContainers(app, "dev-proxy")
    const pnpmDev = (...args: ReadonlyArray<string>) =>
      Effect.ignore(runCommand(app.directory, "pnpm", ["dev", ...args]))
    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        yield* pnpmDev("down")
        if (postgresBefore === "") yield* pnpmDev("services", "down")
        if (proxyBefore === "") yield* pnpmDev("proxy", "down")
      }),
    )
  })

/** Starts `pnpm dev` on a host of the run's own; what it makes on the machine goes when the scope closes. */
const startDevFromNothing = (app: GeneratedApp) =>
  Effect.gen(function* () {
    yield* cleanUpAfter(app).pipe(inStep("docker ps"))
    yield* ownBranch(app).pipe(inStep("git"))
    return yield* startDev(app).pipe(inStep("pnpm dev"))
  })

const fail = (detail: string) => new CheckFailedError({ detail })

export const devStackRoundTrip: Check = {
  name: "pnpm dev from nothing answers POST /api/notes and GET /api/notes over HTTPS, pnpm dev run pnpm test passes, pnpm dev down removes the checkout's database and route",
  run: (app) =>
    Effect.gen(function* () {
      const dev = yield* startDevFromNothing(app)
      const ca = yield* proxyCertificate(app, "root.crt")
      yield* notesRoundTripAt((path) => `${dev.url}${path}`).pipe(
        Effect.provide(trustingTheProxy(ca)),
        inStep("POST /api/notes, then GET /api/notes"),
      )
      yield* succeeded(app, "pnpm", ["dev", "run", "pnpm", "test"]).pipe(inStep("pnpm dev run pnpm test"))

      const database = yield* succeeded(app, "pnpm", [
        "--silent",
        "dev",
        "psql",
        "-tAc",
        "SELECT current_database()",
      ])
      const host = new URL(dev.url).host
      const up = { database: yield* databaseExists(app, database), routes: yield* routesOf(host) }
      if (!up.database || up.routes.length !== 1) {
        return yield* fail(
          `expected database ${database} and one route for ${host}, found ${JSON.stringify(up)}`,
        )
      }

      yield* dev.stop.pipe(inStep("stopping pnpm dev"))
      yield* succeeded(app, "pnpm", ["dev", "down"]).pipe(inStep("pnpm dev down"))
      const left = [
        ...((yield* databaseExists(app, database)) ? [`database ${database}`] : []),
        ...(yield* routesOf(host)),
      ]
      if (left.length > 0) {
        return yield* fail(`pnpm dev down left ${left.join(", ")}`)
      }
    }).pipe(Effect.scoped),
}

export const devServesNotesPage: Check = {
  name: "pnpm dev, then in Chromium /notes at the HTTPS URL creates a note and lists it",
  run: (app) =>
    Effect.gen(function* () {
      const dev = yield* startDevFromNothing(app)
      const issuer = yield* proxyCertificate(app, "intermediate.crt")
      yield* notesPageRoundTripAt(dev.url, [trusting(issuer)]).pipe(inStep("/notes in Chromium"))
    }).pipe(Effect.scoped),
}
