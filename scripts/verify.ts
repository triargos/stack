import { NodeHttpServer, NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, Exit, FileSystem } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import { createServer } from "node:http"
import { homedir } from "node:os"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { buildCatalogDocument, catalogDocumentPath } from "./catalog-document.ts"
import { createNote, inChromium, showsHeading, useTwoFactor } from "./verify/browser.ts"
import { serveCatalog } from "./verify/catalog-server.ts"
import { capture, logPath, run, start, step, StepFailed } from "./verify/command.ts"

const stackEffectBinary = fileURLToPath(new URL("../node_modules/.bin/stack-effect", import.meta.url))

/** The state of the machine's HTTPS proxy, which `pnpm dev` shares between every app. */
const proxyHome = `${homedir()}/.local/state/dev-proxy`

/** Compares two apps' files, whatever the order of the lines, and of the words in one: a structured edit adds an import, a key or an argument at the end. `pnpm install` writes `pnpm-*.yaml`. */
const sameLines = `
  lines() {
    cd "$1" && grep -r . . --exclude-dir={.git,node_modules} --exclude={pnpm-*.yaml,*.tsbuildinfo} | perl -lpe '$_ = join " ", sort split /[\\s,()]+/' | sort
  }
  diff <(lines "$0") <(lines "$1")`

const freePort = NodeHttpServer.make(createServer, { port: 0 }).pipe(
  Effect.map(({ address }) => ("port" in address ? String(address.port) : "")),
  Effect.scoped,
)

const expect = <A, E, R>(name: string, actual: Effect.Effect<A, E, R>, expected: A) =>
  step(
    name,
    Effect.flatMap(actual, (found) =>
      isDeepStrictEqual(found, expected)
        ? Effect.void
        : new StepFailed({ message: `expected ${JSON.stringify(expected)}, found ${JSON.stringify(found)}` }),
    ),
  )

/** The run's folder. A passing run removes it, for it fills gigabytes; a failed one keeps it to look into. */
const workFolder = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  return yield* Effect.acquireRelease(fs.makeTempDirectory({ prefix: "stack-verify-" }), (folder, exit) =>
    Exit.isSuccess(exit)
      ? Effect.orDie(fs.remove(folder, { recursive: true }))
      : Console.log(`\nkept ${folder}\nlog ${logPath}`),
  )
})

/** Makes one app and uses it as its developer would, up to the first step that fails. */
const verify = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const catalogUrl = yield* step(
    "build and serve the catalog",
    Effect.andThen(buildCatalogDocument, serveCatalog(catalogDocumentPath)),
  )
  yield* fs.remove(logPath, { force: true })
  const folder = yield* workFolder

  // The name is new in every run, so the app's host and its database are no other checkout's.
  const name = `verify-${Date.now().toString(36)}`
  const cwd = `${folder}/${name}`
  const pnpmIn =
    (directory: string) =>
    (...args: ReadonlyArray<string>) =>
      run("pnpm", args, { cwd: directory })
  const pnpm = pnpmIn(cwd)
  const stackEffect = (directory: string, ...args: ReadonlyArray<string>) =>
    // A cache of the run's own, so that no earlier catalog is served from it.
    run(stackEffectBinary, args, { cwd: directory, env: { XDG_CACHE_HOME: `${folder}/cache` } })
  // CI makes `--frozen-lockfile` pnpm's default, and a fresh app has no lockfile.
  const install = ["install", "--no-frozen-lockfile"]

  const startServer = Effect.fn("startServer")(function* (...command: ReadonlyArray<string>) {
    const port = yield* freePort
    yield* start("pnpm", command, {
      cwd,
      env: { APP_ENVIRONMENT: "production", PORT: port },
      ready: /(Listening on)/,
    })
    return `http://127.0.0.1:${port}`
  })

  const containers = (project: "dev-postgres" | "dev-proxy") =>
    capture("docker", ["ps", "--quiet", "--filter", `label=com.docker.compose.project=${project}`], { cwd })
  const devContainers = Effect.all({ postgres: containers("dev-postgres"), proxy: containers("dev-proxy") })

  /** How many databases the app has on the machine's PostgreSQL, and how many routes in its HTTPS proxy. */
  const devTraces = Effect.gen(function* () {
    const postgres = yield* containers("dev-postgres")
    const sql = `SELECT count(*) FROM pg_database WHERE datname LIKE '${name}%'`
    const psql = ["exec", postgres, "psql", "--username", "postgres", "--tuples-only", "--command", sql]
    const databases = Number(yield* capture("docker", psql, { cwd }))
    const routes = yield* fs.glob(`compose-routes/${name}*`, { root: proxyHome })
    return { databases, routes: routes.length }
  })

  // A bare app, without a database.
  const create = (directory: string, app: string, ...targets: ReadonlyArray<string>) => {
    const flags = [
      "--yes",
      "--package-manager",
      "pnpm",
      "--typescript",
      "7",
      "--catalog",
      `stack=${catalogUrl}`,
    ]
    return stackEffect(
      directory,
      "create",
      app,
      ...flags,
      ...targets.flatMap((target) => ["--target", target]),
    )
  }
  yield* create(folder, name, "server/")
  yield* pnpm(...install)
  yield* run("test", ["-f", ".claude/skills/effect-ddd/SKILL.md"], { cwd })
  yield* pnpm("check")
  yield* pnpm("test")
  yield* startServer("start").pipe(
    Effect.flatMap((url) =>
      expect(
        "GET /api/health",
        Effect.flatMap(HttpClient.get(`${url}/api/health`), (response) => response.json),
        { status: "ok" },
      ),
    ),
    Effect.scoped,
  )

  // Every block, added to the app that exists.
  yield* stackEffect(cwd, "add", "--yes", "--target", "web/")
  yield* stackEffect(cwd, "add", "--yes", "--target", "web/:ui")
  yield* stackEffect(cwd, "add", "--yes", "--target", "web/:notes-page")
  yield* stackEffect(cwd, "add", "--yes", "--target", "web/:login-page")

  // The same app, created with every block at once.
  const created = `${folder}/created`
  yield* fs.makeDirectory(created)
  yield* create(created, name, "web/:notes-page", "web/:login-page")
  yield* step(
    "it has the same lines as the app that got them one by one",
    capture("bash", ["-c", sameLines, cwd, `${created}/${name}`], { cwd: folder }),
  )

  yield* pnpm(...install)
  yield* pnpm("format")
  yield* pnpm("check")
  yield* pnpm("build")
  const migrations = fs.readDirectory(`${cwd}/packages/db/drizzle`)
  const migrationsBefore = yield* migrations
  yield* pnpm("db:generate")
  yield* expect("the blocks' migrations make their tables", migrations, migrationsBefore)

  // AuthKit without the login block, for a login of one's own.
  const authKitName = `${name}-auth-kit`
  const pnpmInAuthKit = pnpmIn(`${folder}/${authKitName}`)
  yield* create(folder, authKitName, "server/:auth-kit", "server/:example")
  yield* pnpmInAuthKit(...install)
  yield* pnpmInAuthKit("format")
  yield* pnpmInAuthKit("check")
  const authKitMigrations = fs.readDirectory(`${folder}/${authKitName}/packages/db/drizzle`)
  const authKitMigrationsBefore = yield* authKitMigrations
  yield* pnpmInAuthKit("db:generate")
  yield* expect("AuthKit's migration makes its tables", authKitMigrations, authKitMigrationsBefore)

  // The app in development and as built, on one database.
  const containersBefore = yield* step("find the dev containers that run already", devContainers)
  yield* Effect.gen(function* () {
    const devUrl = yield* start("pnpm", ["dev"], { cwd, ready: /answers at (https:\/\/\S+)/ })
    yield* inChromium("the notes page of `pnpm dev` creates a note", createNote(devUrl))
    yield* pnpm("dev", "run", "pnpm", "test")
    const builtUrl = yield* startServer("dev", "run", "pnpm", "start")
    yield* inChromium("the notes page of the built app creates a note", createNote(builtUrl))
    yield* inChromium("two-factor authentication guards a login", useTwoFactor(builtUrl))
    const unknownPage = `${builtUrl}/no/such/page`
    yield* inChromium("an unknown path shows the not-found page", showsHeading(unknownPage, "Page not found"))

    yield* expect("`pnpm dev` made one database and one route", devTraces, { databases: 1, routes: 1 })
    yield* pnpm("dev", "stop")
    yield* pnpm("dev", "down")
    yield* expect("`pnpm dev down` removed both", devTraces, { databases: 0, routes: 0 })

    yield* pnpmInAuthKit("dev", "run", "pnpm", "test").pipe(
      Effect.ensuring(Effect.ignore(pnpmInAuthKit("dev", "down"))),
    )
  }).pipe(
    Effect.onError(() => pnpm("dev", "stop").pipe(Effect.andThen(pnpm("dev", "down")), Effect.ignore)),
    Effect.scoped,
    Effect.ensuring(
      Effect.gen(function* () {
        if (containersBefore.postgres === "") yield* pnpm("dev", "services", "down")
        if (containersBefore.proxy === "") yield* pnpm("dev", "proxy", "down")
        yield* expect("no other dev containers run than before", devContainers, containersBefore)
      }).pipe(Effect.orDie),
    ),
  )
})

verify.pipe(
  Effect.scoped,
  Effect.provide([NodeServices.layer, FetchHttpClient.layer]),
  // A failed step has printed why.
  NodeRuntime.runMain({ disableErrorReporting: true }),
)
