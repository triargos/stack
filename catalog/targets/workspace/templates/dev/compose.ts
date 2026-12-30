import { Array, Effect, FileSystem } from "effect"
import { composeRoutes, proxyHome, runningProxies } from "./proxy.ts"
import { checked, exclusive, repoRoot, type Env } from "./stage.ts"

const compose = (project: string, files: ReadonlyArray<string>) => [
  "compose",
  "--env-file",
  "/dev/null",
  "--project-name",
  project,
  ...Array.flatMap(files, (file) => ["--file", `${repoRoot}/dev/${file}`]),
]

export const services = compose("dev-postgres", ["services.yaml"])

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

// One `docker compose` change on the machine at a time: two checkouts starting at once would race for one container.
const locked = <A, E, R>(change: Effect.Effect<A, E, R>) =>
  exclusive(`${proxyHome}/deploy.pid`).pipe(Effect.andThen(change), Effect.scoped)

export const startPostgres = locked(up(services))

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

export const servicesDown = locked(checked("docker", [...services, "down", "--volumes"]))

export const proxyDown = locked(checked("docker", [...proxy, "down"], { env: proxyEnv }))
