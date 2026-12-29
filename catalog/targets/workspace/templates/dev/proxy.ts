import { Array, Effect, FileSystem, String } from "effect"
import * as os from "node:os"
import { app, folder, name, shortLabel } from "./names.ts"
import { capture, checked, DevError } from "./stage.ts"

/** The machine's proxy state: its routes, its Caddyfile and its certificate authority, shared by every checkout. */
export const proxyHome = `${os.homedir()}/.local/state/dev-proxy`

/** Caddy's local CA, made when Caddy first starts and kept in `proxyHome` across recreated containers. */
export const rootCa = `${proxyHome}/data/caddy/pki/authorities/local/root.crt`

/** One route file per checkout. Any Compose proxy that mounts this folder serves them, whichever project started it. */
export const composeRoutes = `${proxyHome}/compose-routes`

/** The containers of the running proxy. On Linux, on the host's network, two projects' proxies can run at once. */
export const runningProxies = capture("docker", [
  "ps",
  "--quiet",
  "--filter",
  `volume=${composeRoutes}`,
  // Docker Desktop matches a bind mount only by its path inside the VM. Repeated filters mean "either".
  "--filter",
  `volume=/host_mnt${composeRoutes}`,
]).pipe(Effect.map((ids) => Array.filter(String.split(ids, "\n"), String.isNonEmpty)))

const defaultBranches = new Set(["main", "master"])

const label = (value: string) => shortLabel(value, 63)

/** `<branch>.<app>.localhost`; `<app>.localhost` on the default branch; the checkout's folder when detached. */
const hostname = Effect.gen(function* () {
  const branch = yield* capture("git", ["rev-parse", "--abbrev-ref", "HEAD"]).pipe(
    Effect.orElseSucceed(() => "HEAD"),
  )

  if (defaultBranches.has(branch)) {
    return `${label(app)}.localhost`
  }

  return `${label(branch === "HEAD" || branch === "" ? folder : branch)}.${label(app)}.localhost`
})

export const baseUrl = Effect.map(hostname, (host) => `https://${host}`)

// Native Linux Docker reaches the app on the host's loopback through the host network (`proxy.linux.yaml`); Docker
// Desktop and OrbStack forward `host.docker.internal` to it.
const upstreamHost = process.platform === "linux" ? "127.0.0.1" : "host.docker.internal"

// Docker Desktop's and OrbStack's forward to the host refuses some of many connections opened at once
// (`connect: broken pipe`): a dial that failed sent nothing, so Caddy tries it again.
const reverseProxy = (path: string, port: number) =>
  Array.join([`\treverse_proxy ${path} ${upstreamHost}:${port} {`, "\t\tlb_try_duration 5s", "\t}"], "\n")

/** The loopback ports behind a host: `server` answers `/api`, `web` every other path, as the server does in production. */
export interface Ports {
  readonly server: number
  readonly web: number
}

// Caddy tries the longer path first.
const site = (host: string, { server, web }: Ports) =>
  Array.join([`${host} {`, reverseProxy("/api/*", server), reverseProxy("/*", web), "}", ""], "\n")

const routeFile = `${composeRoutes}/${name}.caddy`

const reload = Effect.flatMap(
  runningProxies,
  Effect.forEach(
    (container) =>
      checked("docker", [
        "exec",
        container,
        "caddy",
        "reload",
        "--config",
        "/etc/caddy/Caddyfile",
        "--adapter",
        "caddyfile",
      ]),
    { concurrency: 2, discard: true },
  ),
)

// Caddy refuses two sites with one host, and one refused file would fail every other checkout's reload too.
const claimedElsewhere = (host: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const files = yield* fs.readDirectory(composeRoutes)

    const others = Array.filter(
      files,
      (file) => String.endsWith(file, ".caddy") && `${composeRoutes}/${file}` !== routeFile,
    )

    return yield* Effect.filter(
      others,
      (file) =>
        fs.readFileString(`${composeRoutes}/${file}`).pipe(
          Effect.map(String.startsWith(`${host} {`)),
          Effect.orElseSucceed(() => false),
        ),
      { concurrency: 8 },
    )
  })

/** Routes this checkout's host to the app on `ports`. */
export const register = Effect.fn("register")(function* (ports: Ports) {
  const fs = yield* FileSystem.FileSystem
  const host = yield* hostname
  const others = yield* claimedElsewhere(host)

  if (others.length > 0) {
    return yield* DevError.make({
      message: `${host} is routed by another checkout already (${composeRoutes}/${Array.join(others, ", ")}): run \`pnpm dev down\` there, or remove the file if that checkout is gone.`,
    })
  }

  yield* fs.writeFileString(routeFile, site(host, ports))

  // A file Caddy refuses leaves the proxy as it was; taken out again, it cannot fail the other checkouts' reloads.
  return yield* reload.pipe(Effect.tapError(() => fs.remove(routeFile).pipe(Effect.ignore)))
})

/** Removes this checkout's route from the proxy. */
export const unregister = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  yield* fs.remove(routeFile, { force: true })
  yield* reload
})
