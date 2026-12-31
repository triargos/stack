import { Array, Effect, FileSystem, String } from "effect"
import { name } from "./names.ts"
import { composeRoutes, proxyHome, runningProxies } from "./proxy.ts"
import { capture, checked, exclusive, repoRoot, type Env } from "./stage.ts"

const compose = (project: string, files: ReadonlyArray<string>) => [
  "compose",
  "--env-file",
  "/dev/null",
  "--project-name",
  project,
  ...Array.flatMap(files, (file) => ["--file", `${repoRoot}/dev/${file}`]),
]

export const postgres = compose(name, ["postgres.yaml"])

const proxy = compose(
  "dev-proxy",
  process.platform === "linux" ? ["proxy.yaml", "proxy.linux.yaml"] : ["proxy.yaml"],
)

const proxyEnv = {
  PROXY_HOME: proxyHome,
  PROXY_USER: `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`,
}

const up = (project: ReadonlyArray<string>, env: Env = {}) =>
  checked("docker", [...project, "up", "--detach", "--wait", "--wait-timeout", "90"], { env })

const down = (project: ReadonlyArray<string>, env: Env = {}) =>
  checked("docker", [...project, "down", "--volumes"], { env })

// One change to the machine's containers at a time: two checkouts starting at once would race for the one proxy.
const locked = <A, E, R>(change: Effect.Effect<A, E, R>) =>
  exclusive(`${proxyHome}/deploy.pid`).pipe(Effect.andThen(change), Effect.scoped)

export const startPostgres = up(postgres)

export const removePostgres = down(postgres)

const strayPostgres = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem

  const rows = yield* capture("docker", [
    "ps",
    "--all",
    "--filter",
    "label=dev.postgres",
    "--format",
    '{{.Label "com.docker.compose.project"}} {{.Label "com.docker.compose.project.working_dir"}}',
  ])

  const checkouts = Array.map(Array.filter(String.split(rows, "\n"), String.isNonEmpty), String.split(" "))

  const gone = yield* Effect.filter(
    checkouts,
    ([, folder]) => Effect.map(fs.exists(folder ?? ""), (exists) => !exists),
    { concurrency: 8 },
  )

  return Array.map(gone, ([project]) => project ?? "")
})

// A checkout deleted without `pnpm dev down` leaves its PostgreSQL and its volume behind.
export const removeStrayPostgres = strayPostgres.pipe(
  Effect.flatMap(
    Effect.forEach((project) => down(["compose", "--project-name", project]), { discard: true }),
  ),
  locked,
)

// Docker would create a missing bind-mount source as root; on Linux Caddy runs as this user and could not write it.
const prepareProxyHome = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  yield* Effect.forEach(
    [composeRoutes, `${proxyHome}/data`, `${proxyHome}/config`],
    (folder) => fs.makeDirectory(folder, { recursive: true }),
    { concurrency: 3, discard: true },
  )
  yield* fs.copyFile(`${repoRoot}/dev/Caddyfile`, `${proxyHome}/Caddyfile`)
})

export const startProxy = Effect.gen(function* () {
  const running = yield* runningProxies

  if (running.length === 0) {
    yield* locked(prepareProxyHome.pipe(Effect.andThen(up(proxy, proxyEnv))))
  }
})

export const proxyDown = locked(checked("docker", [...proxy, "down"], { env: proxyEnv }))
