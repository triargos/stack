import { Array, Effect, FileSystem, Option, String } from "effect"
import * as os from "node:os"
import { app, folder, name, shortLabel } from "./names.ts"
import { capture, checked, DevError } from "./stage.ts"

/** The machine's proxy state: its routes, its Caddyfile and its certificate authority, shared by every checkout. */
export const proxyHome = `${os.homedir()}/.local/state/dev-proxy`

/** Caddy's local CA, made when Caddy first starts and kept in `proxyHome` across recreated containers. */
export const rootCa = `${proxyHome}/data/caddy/pki/authorities/local/root.crt`

/**
 * The running proxy of a routes folder, and the Caddyfile that imports the folder, inside its container. On Linux, where
 * Caddy shares the host's network, two projects' proxies can serve one folder at once: each gets every change.
 */
export interface Proxy {
  readonly containers: Array.NonEmptyReadonlyArray<string>
  readonly routes: string
  readonly caddyfile: string
}

/** The routes folder of the proxy `proxy.yaml` starts; any other Compose proxy that mounts it serves it as well. */
export const composeRoutes = `${proxyHome}/compose-routes`

// The proxies that serve this machine's checkouts: Compose's, and the one an earlier dev platform started, which writes
// its Caddyfile into its container. Either serves this checkout's route.
const proxies = [
  { routes: composeRoutes, caddyfile: "/etc/caddy/Caddyfile" },
  { routes: `${proxyHome}/routes`, caddyfile: "/tmp/Caddyfile" },
] as const

const mounting = (routes: string) =>
  // Docker Desktop matches a bind mount only by its path inside the VM, `/host_mnt/...`. Repeated filters mean "either".
  capture("docker", [
    "ps",
    "--quiet",
    "--filter",
    `volume=${routes}`,
    "--filter",
    `volume=/host_mnt${routes}`,
  ]).pipe(Effect.map((ids) => Array.filter(String.split(ids, "\n"), String.isNonEmpty)))

/** The running proxy that mounts one of the routes folders, whoever started it. */
export const runningProxy = Effect.forEach(
  proxies,
  ({ routes, caddyfile }) =>
    Effect.map(mounting(routes), (containers) =>
      Array.isReadonlyArrayNonEmpty(containers)
        ? Option.some<Proxy>({ containers, routes, caddyfile })
        : Option.none<Proxy>(),
    ),
  { concurrency: 2 },
).pipe(Effect.map((found) => Option.firstSomeOf(found)))

const defaultBranches = new Set(["main", "master"])

const label = (value: string) => shortLabel(value, 63)

/** `<branch>.<app>.localhost`; `<app>.localhost` on the default branch; the checkout's folder when detached. */
export const hostname = Effect.gen(function* () {
  const branch = yield* capture("git", ["rev-parse", "--abbrev-ref", "HEAD"]).pipe(
    Effect.orElseSucceed(() => "HEAD"),
  )

  if (defaultBranches.has(branch)) {
    return `${label(app)}.localhost`
  }

  return `${label(branch === "HEAD" || branch === "" ? folder : branch)}.${label(app)}.localhost`
})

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

const routeFile = (routes: string) => `${routes}/${name}.caddy`

const reload = (proxy: Proxy) =>
  Effect.forEach(
    proxy.containers,
    (container) =>
      checked("docker", [
        "exec",
        container,
        "caddy",
        "reload",
        "--config",
        proxy.caddyfile,
        "--adapter",
        "caddyfile",
      ]),
    { concurrency: 2, discard: true },
  )

// Caddy refuses two sites with one host, and one refused file would fail every other checkout's reload too.
const claimedElsewhere = (routes: string, host: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const files = yield* fs.readDirectory(routes)

    const others = Array.filter(
      files,
      (file) => String.endsWith(file, ".caddy") && `${routes}/${file}` !== routeFile(routes),
    )

    return yield* Effect.filter(
      others,
      (file) =>
        fs.readFileString(`${routes}/${file}`).pipe(
          Effect.map(String.startsWith(`${host} {`)),
          Effect.orElseSucceed(() => false),
        ),
      { concurrency: 8 },
    )
  })

/** Routes `host` to the app on `ports`, through `proxy`. */
export const register = Effect.fn("register")(function* (proxy: Proxy, host: string, ports: Ports) {
  const fs = yield* FileSystem.FileSystem
  const others = yield* claimedElsewhere(proxy.routes, host)

  if (others.length > 0) {
    return yield* DevError.make({
      message: `${host} is routed by another checkout already (${proxy.routes}/${Array.join(others, ", ")}): run \`pnpm dev down\` there, or remove the file if that checkout is gone.`,
    })
  }

  yield* fs.writeFileString(routeFile(proxy.routes), site(host, ports))

  // A file Caddy refuses leaves the proxy as it was; taken out again, it cannot fail the other checkouts' reloads.
  return yield* reload(proxy).pipe(
    Effect.tapError(() => fs.remove(routeFile(proxy.routes)).pipe(Effect.ignore)),
  )
})

/** Removes this checkout's route from every routes folder, and from the running proxy. */
export const unregister = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  yield* Effect.forEach(proxies, ({ routes }) => fs.remove(routeFile(routes), { force: true }), {
    concurrency: 2,
    discard: true,
  })
  const proxy = yield* runningProxy

  if (Option.isSome(proxy)) {
    yield* reload(proxy.value)
  }
})
