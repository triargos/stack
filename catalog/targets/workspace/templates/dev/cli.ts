import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, FileSystem, Option, Schedule, Stdio } from "effect"
import { Argument, CliConfig, Command, GlobalFlag } from "effect/cli"
import { Digest, SecureRandom } from "effect/crypto"
import * as os from "node:os"
import { proxyDown as removeProxy, servicesDown as removeServices } from "./compose.ts"
import { migrate, psql, reset } from "./database.ts"
import { describe } from "./describe.ts"
import { appEnvironment, current } from "./environment.ts"
import { rootCa } from "./proxy.ts"
import { attached, DevError, runningPid } from "./stage.ts"
import { down, start } from "./start.ts"

// A process gone in between has nothing left to stop.
const interrupt = (pid: string) =>
  Effect.try({ try: () => process.kill(Number(pid), "SIGINT"), catch: () => "gone" }).pipe(Effect.ignore)

// Ctrl-C to the `pnpm dev` of this checkout, from anywhere: the app stops, the machine's services keep running.
const stop = Command.make("stop", {}, () =>
  Effect.gen(function* () {
    const running = yield* runningPid

    if (Option.isNone(running)) {
      yield* Console.log("`pnpm dev` does not run in this checkout.")

      return
    }

    const pid = running.value
    yield* interrupt(pid)
    yield* runningPid.pipe(
      Effect.repeat({ until: Option.isNone, schedule: Schedule.spaced("250 millis") }),
      Effect.timeoutOrElse({
        duration: "30 seconds",
        orElse: () =>
          Effect.fail(
            DevError.make({
              message: `\`pnpm dev\` (process ${pid}) still runs 30 s after Ctrl-C: kill -9 ${pid}`,
            }),
          ),
      }),
    )
    yield* Console.log(`Stopped \`pnpm dev\` (process ${pid}); the machine's services keep running.`)
  }),
).pipe(
  Command.withDescription(
    "Stop this checkout's running `pnpm dev`, as Ctrl-C does; the machine's services keep running.",
  ),
)

// The login keychain asks for the user's password itself. Other systems keep their trust stores elsewhere.
const proxyTrust = Command.make("trust", {}, () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem

    if (!(yield* fs.exists(rootCa))) {
      return yield* DevError.make({ message: `The HTTPS proxy has no CA yet (${rootCa}): run \`pnpm dev\`.` })
    }

    if (process.platform !== "darwin") {
      return yield* DevError.make({
        message: `The HTTPS proxy's CA is ${rootCa}: add it to your browser's trust store.`,
      })
    }

    return yield* attached("security", [
      "add-trusted-cert",
      "-r",
      "trustRoot",
      "-k",
      `${os.homedir()}/Library/Keychains/login.keychain-db`,
      rootCa,
    ])
  }),
).pipe(
  Command.withDescription(
    "Trust the proxy's certificates in the macOS login keychain, for Chrome and Safari.",
  ),
)

const proxy = Command.make("proxy").pipe(
  Command.withDescription("The machine's HTTPS proxy that every checkout shares; `pnpm dev` starts it."),
  Command.withSubcommands([
    Command.make("down", {}, () => removeProxy).pipe(
      Command.withDescription(
        "Remove the proxy `pnpm dev` started; the routes and the CA stay for the next start.",
      ),
    ),
    proxyTrust,
  ]),
)

const services = Command.make("services").pipe(
  Command.withDescription("The machine's PostgreSQL that every checkout shares; `pnpm dev` starts it."),
  Command.withSubcommands([
    Command.make("down", {}, () => removeServices).pipe(
      Command.withDescription("Remove the machine's PostgreSQL and every checkout's database on it."),
    ),
  ]),
)

const status = Effect.gen(function* () {
  const pid = yield* runningPid
  const url = yield* current.pipe(Effect.option)

  if (Option.isSome(pid)) {
    return `Running (process ${pid.value}) at ${Option.match(url, { onNone: () => "", onSome: (env) => env.BASE_URL })}`
  }

  return Option.match(url, {
    onNone: () => "Stopped. Run `pnpm dev` to start this checkout.",
    onSome: (env) => `Stopped. Last URL ${env.BASE_URL}`,
  })
})

const psqlArgs = Argument.String("args").pipe(Argument.variadic())

const command = Argument.String("command").pipe(Argument.variadic({ min: 1 }))

const dev = Command.make("dev", {}, () => start).pipe(
  Command.withDescription("Start the machine's services, migrate this checkout's database and run the app."),
  Command.withSubcommands([
    stop,
    Command.make("down", {}, () => down).pipe(
      Command.withDescription("Remove this checkout's database and route. Stop `pnpm dev` first."),
    ),
    Command.make("migrate", {}, () => Effect.flatMap(current, migrate)).pipe(
      Command.withDescription("Apply the pending migrations to this checkout's database."),
    ),
    Command.make("reset", {}, () => Effect.flatMap(current, reset)).pipe(
      Command.withDescription("Replace this checkout's database with an empty one and migrate it."),
    ),
    Command.make("psql", { args: psqlArgs }, ({ args }) => Effect.andThen(current, psql(args))).pipe(
      Command.withDescription("psql on this checkout's database (`pnpm dev psql -c '\\dt'`)."),
    ),
    Command.make("run", { command }, ({ command: [executable = "", ...rest] }) =>
      current.pipe(
        Effect.flatMap(appEnvironment),
        Effect.flatMap((env) => attached(executable, rest, { env })),
      ),
    ).pipe(Command.withDescription("Run a command with the app's environment (`pnpm dev run pnpm test`).")),
    proxy,
    services,
    describe((): Command.Command.Any => dev, status),
  ]),
)

// `run` and `psql` pass their arguments on as typed, flags included; `pnpm dev run -- --help` passes `--help` on.
const passthrough = (argv: ReadonlyArray<string>) => {
  const [first, ...rest] = argv
  const forwards = (first === "run" || first === "psql") && !["--", "--help", "-h"].includes(rest[0] ?? "")

  return forwards ? [first, "--", ...rest] : argv
}

Effect.gen(function* () {
  const argv = yield* (yield* Stdio.Stdio).args
  yield* Command.runWith(dev, { version: "1.0.0" })(passthrough(argv))
}).pipe(
  Effect.scoped,
  Effect.provide([
    CliConfig.layer({ builtIns: [GlobalFlag.Help, GlobalFlag.Completions] }),
    NodeServices.layer,
    SecureRandom.layerWebCrypto,
    Digest.layerWebCrypto,
  ]),
  NodeRuntime.runMain,
)
