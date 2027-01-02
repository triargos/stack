import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Array, Config, Effect, FileSystem, pipe, Record, Schedule, Schema, Stdio, String } from "effect"
import { Digest } from "effect/crypto"
import { Base64, Fnv1a } from "effect/encoding"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import * as os from "node:os"
import { parseEnv } from "node:util"

class CommandFailedError extends Schema.TaggedError<CommandFailedError>()("CommandFailedError", {
  message: Schema.String,
}) {}

const root = String.replace(import.meta.dirname, /\/dev$/, "")

const dnsLabel = (name: string) =>
  pipe(
    String.toLowerCase(name),
    String.replaceAll(/[^a-z0-9]+/g, "-"),
    String.slice(0, 50),
    String.replaceAll(/^-+|-+$/g, ""),
  )

const app = dnsLabel("{{stack:projectName}}")

const folder = dnsLabel(Array.lastNonEmpty(String.split(root, "/")))

const host = folder === app ? `${app}.localhost` : `${folder}.${app}.localhost`

// Each checkout has its own three ports, below those that Linux and macOS hand out by themselves.
const port = 10_000 + (Fnv1a.hash32(root) % 7_000) * 3

const proxyHome = `${os.homedir()}/.local/state/dev-proxy`

const rootCertificate = "/data/caddy/pki/authorities/local/root.crt"

const onLinux = process.platform === "linux"

const developmentSecret = Effect.fn("developmentSecret")(function* (key: string) {
  const digest = yield* Digest.Digest
  const bytes = yield* digest.digest(Digest.sha256, new TextEncoder().encode(key))

  return Base64.encode(bytes)
})

// A setting that is empty in `.env.example` is a secret: Git holds none that someone could copy to production.
const appSettings = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const file = `${root}/apps/server/.env.example`
  const examples = (yield* fs.exists(file)) ? yield* fs.readFileString(file) : ""

  const defaults = yield* Effect.all(
    Record.map(parseEnv(examples), (value = "", key) =>
      value === "" ? developmentSecret(key) : Effect.succeed(value),
    ),
    { concurrency: 1 },
  )

  return yield* Config.all(
    Record.map(defaults, (value, key) => Config.String(key).pipe(Config.withDefault(value))),
  )
})

const environment = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const hasWeb = yield* fs.exists(`${root}/apps/web`)

  return {
    ...(yield* appSettings),
    APP_ENVIRONMENT: "development",
    BASE_URL: `https://${host}`,
    DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
    NODE_EXTRA_CA_CERTS: `${proxyHome}/root.crt`,
    APP_HOST: onLinux ? "127.0.0.1" : "host.docker.internal",
    POSTGRES_PORT: `${port}`,
    SERVER_PORT: `${port + 1}`,
    WEB_PORT: `${hasWeb ? port + 2 : port + 1}`,
    HOST_USER: onLinux ? `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}` : "",
    COMPOSE_FILE: `${root}/dev/compose.yaml`,
    COMPOSE_PROJECT_NAME: `${folder}-${port}`,
  }
})

type Environment = Readonly<Record<string, string>>

const runCommand = (command: string, args: ReadonlyArray<string>, env: Environment) =>
  ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
    spawner.exitCode(
      ChildProcess.make(command, args, {
        cwd: root,
        env,
        extendEnv: true,
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
        forceKillAfter: "10 seconds",
      }),
    ),
  ).pipe(
    Effect.filterOrFail(
      (code) => code === 0,
      (code) =>
        CommandFailedError.make({
          message: `\`${Array.join([command, ...args], " ")}\` ended with exit code ${code}`,
        }),
    ),
  )

/** The command takes this process's place, and with it the terminal, the signals and the exit code. */
const become = (command: ReadonlyArray<string>, env: Environment) =>
  Effect.sync(() => {
    const settings = Array.map(Record.toEntries(env), ([key, value]) => `${key}=${value}`)

    process.execve?.("/usr/bin/env", ["env", ...settings, ...command])
  }).pipe(Effect.andThen(CommandFailedError.make({ message: "`pnpm dev` runs only on macOS and Linux" })))

// Two checkouts that start at once can both try to make the one proxy; the second finds it there when it tries again.
const startContainers = (compose: ReadonlyArray<string>, env: Environment) =>
  runCommand("docker", [...compose, "up", "--detach", "--wait"], env).pipe(
    Effect.retry({ times: 2, schedule: Schedule.spaced("1 second") }),
  )

const startProxy = Effect.fn("startProxy")(function* (env: Environment) {
  const fs = yield* FileSystem.FileSystem
  const files = onLinux ? ["proxy.yaml", "proxy.linux.yaml"] : ["proxy.yaml"]
  const compose = ["compose", ...Array.flatMap(files, (file) => ["--file", `${root}/dev/${file}`])]
  const proxyEnv = { ...env, COMPOSE_PROJECT_NAME: "dev-proxy", PROXY_HOME: proxyHome }

  yield* fs.makeDirectory(`${proxyHome}/data`, { recursive: true })
  yield* startContainers(compose, proxyEnv)
  // Caddy lets only its own user read its folder.
  yield* runCommand(
    "docker",
    [...compose, "--progress", "quiet", "cp", `caddy:${rootCertificate}`, `${proxyHome}/root.crt`],
    proxyEnv,
  )
})

const startPostgres = Effect.fn("startPostgres")(function* (env: Environment) {
  const fs = yield* FileSystem.FileSystem

  yield* fs.makeDirectory(`${root}/.dev/postgres`, { recursive: true })
  yield* startContainers(["compose"], env)
  yield* runCommand("pnpm", ["--silent", "db:migrate"], env)
})

Effect.gen(function* () {
  const command = yield* (yield* Stdio.Stdio).args
  const env = yield* environment

  yield* Effect.all([startProxy(env), startPostgres(env)], { concurrency: 2 })

  return yield* become(command, env)
}).pipe(Effect.provide([NodeServices.layer, Digest.layerWebCrypto]), NodeRuntime.runMain)
