import { NodeHttpServer, NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, Exit, FileSystem, Schedule } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import { createServer } from "node:http"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { buildCatalogDocument, catalogDocumentPath } from "./catalog-document.ts"
import { createNote, inChromium, showsHeading, useTwoFactor } from "./verify/browser.ts"
import { serveCatalog } from "./verify/catalog-server.ts"
import { capture, logPath, run, start, step, StepFailed } from "./verify/command.ts"

const stackEffectBinary = fileURLToPath(new URL("../node_modules/.bin/stack-effect", import.meta.url))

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

const workFolder = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  return yield* Effect.acquireRelease(fs.makeTempDirectory({ prefix: "stack-verify-" }), (folder, exit) =>
    Exit.isSuccess(exit)
      ? Effect.orDie(fs.remove(folder, { recursive: true }))
      : Console.log(`\nkept ${folder}\nlog ${logPath}`),
  )
})

const verify = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const catalogUrl = yield* step(
    "build and serve the catalog",
    Effect.andThen(buildCatalogDocument, serveCatalog(catalogDocumentPath)),
  )
  yield* fs.remove(logPath, { force: true })
  const folder = yield* workFolder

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

  const docker = (...args: ReadonlyArray<string>) => capture("docker", args, { cwd: folder })
  const proxyContainer = docker("ps", "--quiet", "--filter", "label=com.docker.compose.project=dev-proxy")
  // Every app of this run is named `${name}…`, and so is the Compose project of each checkout.
  const databases = (...flags: ReadonlyArray<string>) =>
    Effect.map(docker("ps", "--quiet", "--filter", `name=^${name}`, ...flags), (ids) =>
      ids.split("\n").filter((id) => id !== ""),
    )
  const removeDatabases = Effect.gen(function* () {
    const ids = yield* databases("--all")
    if (ids.length > 0) yield* docker("rm", "--force", "--volumes", ...ids)
    const networks = yield* docker("network", "ls", "--quiet", "--filter", `name=^${name}`)
    if (networks !== "") yield* docker("network", "rm", ...networks.split("\n"))
  })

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

  yield* stackEffect(cwd, "add", "--yes", "--target", "web/")
  yield* stackEffect(cwd, "add", "--yes", "--target", "web/:ui")
  yield* stackEffect(cwd, "add", "--yes", "--target", "web/:notes-page")
  yield* stackEffect(cwd, "add", "--yes", "--target", "web/:login-page")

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

  const proxyBefore = yield* step("find the dev proxy that runs already", proxyContainer)
  yield* Effect.gen(function* () {
    yield* Effect.gen(function* () {
      const devUrl = yield* start("pnpm", ["dev"], { cwd, ready: /answers at (https:\/\/\S+)/ })
      yield* inChromium("the notes page of `pnpm dev` creates a note", createNote(devUrl))
      yield* pnpm("dev:run", "pnpm", "test")
      const builtUrl = yield* startServer("dev:run", "pnpm", "start")
      yield* inChromium("the notes page of the built app creates a note", createNote(builtUrl))
      yield* inChromium("two-factor authentication guards a login", useTwoFactor(builtUrl))
      const unknownPage = `${builtUrl}/no/such/page`
      yield* inChromium(
        "an unknown path shows the not-found page",
        showsHeading(unknownPage, "Page not found"),
      )
    }).pipe(Effect.scoped)

    yield* pnpmInAuthKit("dev:run", "pnpm", "test")
    const running = Effect.map(databases(), (ids) => ids.length)
    yield* expect("each app has a PostgreSQL of its own", running, 2)
    yield* fs.remove(cwd, { recursive: true })
    yield* fs.remove(`${folder}/${authKitName}`, { recursive: true })
    yield* step(
      "a deleted app's PostgreSQL stops by itself",
      running.pipe(
        Effect.repeat({ until: (count) => count === 0, schedule: Schedule.spaced("1 second") }),
        Effect.timeout("90 seconds"),
      ),
    )
  }).pipe(
    Effect.ensuring(
      Effect.gen(function* () {
        yield* removeDatabases
        if (proxyBefore === "") yield* docker("compose", "--project-name", "dev-proxy", "down")
      }).pipe(Effect.orDie),
    ),
  )
})

verify.pipe(
  Effect.scoped,
  Effect.provide([NodeServices.layer, FetchHttpClient.layer]),
  NodeRuntime.runMain({ disableErrorReporting: true }),
)
