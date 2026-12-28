import { Array, Effect, FileSystem, Option, Record } from "effect"
import * as os from "node:os"
import { secrets, servicesHome, type Secrets } from "./environment.ts"
import { composeRoutes, proxyHome, runningProxy } from "./proxy.ts"
import { capture, checked, DevError, exclusive, repoRoot } from "./stage.ts"

// No `.env` file is read: every value a Compose file names comes from this CLI.
const compose = (project: string, files: ReadonlyArray<string>) => [
  "compose",
  "--env-file",
  "/dev/null",
  "--project-name",
  project,
  ...Array.flatMap(files, (file) => ["--file", `${repoRoot}/dev/${file}`]),
]

/** The machine's PostgreSQL, one for every checkout of every app made from this template. */
export const services = compose("dev-postgres", ["services.yaml"])

const proxy = compose(
  "dev-proxy",
  process.platform === "linux" ? ["proxy.yaml", "proxy.linux.yaml"] : ["proxy.yaml"],
)

// Linux can run without IPv6, and Caddy refuses to start on an address the host does not have.
const hasIpv6Loopback = Array.some(
  Array.flatMap(Record.values(os.networkInterfaces()), (addresses) => addresses ?? []),
  ({ address }) => address === "::1",
)

const proxyEnv = {
  PROXY_HOME: proxyHome,
  PROXY_USER: `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`,
  PROXY_BIND: hasIpv6Loopback ? "127.0.0.1 [::1]" : "127.0.0.1",
}

const up = (project: ReadonlyArray<string>, env: Secrets | typeof proxyEnv) =>
  checked("docker", [...project, "up", "--detach", "--wait", "--wait-timeout", "90"], { env })

// One `docker compose` change on the machine at a time: two checkouts starting at once would race for one container.
const locked = <A, E, R>(change: Effect.Effect<A, E, R>) =>
  exclusive(`${servicesHome}/deploy.pid`).pipe(Effect.andThen(change), Effect.scoped)

/** The machine's PostgreSQL, started when it is not running, and the loopback address Docker gave it. */
export const postgres = Effect.gen(function* () {
  const env = yield* secrets
  yield* locked(up(services, env))
  const address = yield* capture("docker", [...services, "port", "postgres", "5432"])

  if (!/^127\.0\.0\.1:\d+$/.test(address)) {
    return yield* DevError.make({
      message: `PostgreSQL has no loopback port (\`docker compose port\`: ${address})`,
    })
  }

  return { address, password: env.POSTGRES_PASSWORD }
})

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

/** The machine's running HTTPS proxy: the one that already serves the routes folder, or `proxy.yaml`'s, started. */
export const httpsProxy = Effect.gen(function* () {
  const running = yield* runningProxy

  if (Option.isSome(running)) {
    return running.value
  }

  yield* locked(prepareProxyHome.pipe(Effect.andThen(up(proxy, proxyEnv))))
  const started = yield* runningProxy

  if (Option.isNone(started)) {
    return yield* DevError.make({
      message: `The HTTPS proxy started, but no running container mounts ${composeRoutes}`,
    })
  }

  return started.value
})

/** Removes the machine's PostgreSQL and every checkout's database on it. */
export const servicesDown = locked(checked("docker", [...services, "down", "--volumes"]))

/** Removes the proxy that `proxy.yaml` started; a proxy another Compose project or tool started stays. */
export const proxyDown = locked(checked("docker", [...proxy, "down"], { env: proxyEnv }))
