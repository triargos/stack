import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Array, Effect, Layer, Option, Redacted, Runtime, Schema, Stdio } from "effect"
import { Argument, CliConfig, CliError, Command, GlobalFlag, TerminalCapabilities } from "effect/cli"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { appDatabase, postgresUser } from "./postgres.ts"
import { repoRoot, stage, stageOutput, stateStore } from "./stage.ts"

class CommandFailedError extends Schema.TaggedError<CommandFailedError, { readonly brand: unique symbol }>()(
  "CommandFailedError",
  {
    command: Schema.String,
    exitCode: Schema.Int,
  },
) {
  // The command printed its own output; `pnpm dev` exits with its code.
  override get [Runtime.errorExitCode]() {
    return this.exitCode
  }
  // `false` keeps `runMain` from logging it again.
  override get [Runtime.errorReported]() {
    return false
  }
}

class CommandNotStartedError extends Schema.TaggedError<
  CommandNotStartedError,
  { readonly brand: unique symbol }
>()("CommandNotStartedError", { command: Schema.String, cause: Schema.Defect() }) {
  override get [CliError.userMessage]() {
    return `\`${this.command}\` did not start: ${String(this.cause)}`
  }
}

/**
 * Runs `command` in this terminal: Ctrl-C reaches it directly (`detached: false`), and a second SIGINT, which some
 * (alchemy dev) take as "force", follows only when it has not exited 2 s later.
 */
const attached = (command: string, args: ReadonlyArray<string>, env: Readonly<Record<string, string>> = {}) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner

    const child = yield* spawner
      .spawn(
        ChildProcess.make(command, args, {
          cwd: repoRoot,
          env,
          extendEnv: true,
          stdin: "inherit",
          stdout: "inherit",
          stderr: "inherit",
          detached: false,
          forceKillAfter: "20 seconds",
        }),
      )
      .pipe(Effect.mapError((cause) => CommandNotStartedError.make({ command, cause })))

    yield* child.exitCode.pipe(
      Effect.onInterrupt(() =>
        child.exitCode.pipe(
          Effect.timeoutOption("2 seconds"),
          Effect.flatMap(
            Option.match({
              onSome: () => Effect.void,
              onNone: () => child.kill({ killSignal: "SIGINT", forceKillAfter: "20 seconds" }),
            }),
          ),
          Effect.ignore,
        ),
      ),
      Effect.filterOrFail(
        (exitCode) => exitCode === 0,
        (exitCode) => CommandFailedError.make({ command, exitCode }),
      ),
    )
  }).pipe(Effect.scoped)

// No `.env` is read: the stack's values come from its resources.
const alchemy = (...args: ReadonlyArray<string>) =>
  attached(
    `${repoRoot}/dev/node_modules/.bin/alchemy`,
    [...args, "--config", "dev/stack.ts", "--stage", stage, "--env-file", "/dev/null"],
    { DO_NOT_TRACK: "1" },
  )

/** The app's environment, as the stage's last full start left it. */
const appEnvironment = stageOutput.pipe(
  Effect.map(({ env }) => ({ DATABASE_URL: Redacted.value(env.DATABASE_URL), PORT: env.PORT })),
)

/** `psql` in the stage's Postgres container, with a terminal when this one is a terminal. */
const psql = (database: string, args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const { postgres } = yield* stageOutput
    const { canPrompt } = yield* TerminalCapabilities.TerminalCapabilities
    const terminal = canPrompt ? ["--interactive", "--tty"] : ["--interactive"]
    yield* attached("docker", [
      "exec",
      ...terminal,
      postgres.container,
      "psql",
      "--username",
      postgresUser,
      "--dbname",
      database,
      ...args,
    ])
  })

const operands = (name: string, min: number) => Argument.String(name).pipe(Argument.variadic({ min }))

const down = Command.make("down", {}, () => alchemy("destroy", "--yes")).pipe(
  Command.withDescription("Remove the stage: the Postgres container, its volume and the generated password"),
)

const run = Command.make(
  "run",
  { command: operands("command", 1) },
  ({ command: [executable = "", ...args] }) =>
    Effect.flatMap(appEnvironment, (env) => attached(executable, args, env)),
).pipe(
  Command.withDescription("Run a command with the app's environment (DATABASE_URL, PORT)"),
  Command.withExamples([
    { command: "pnpm dev run pnpm test", description: "the tests, on the stage's database" },
  ]),
)

const dbPsql = Command.make("psql", { args: operands("args", 0) }, ({ args }) =>
  psql(appDatabase, args),
).pipe(Command.withDescription("psql on the app's database; arguments pass to psql"))

const dbReset = Command.make("reset", {}, () =>
  psql("postgres", [
    "--quiet",
    "--command",
    `DROP DATABASE IF EXISTS ${appDatabase} WITH (FORCE)`,
    "--command",
    `CREATE DATABASE ${appDatabase}`,
  ]).pipe(Effect.andThen(Effect.flatMap(appEnvironment, (env) => attached("pnpm", ["db:migrate"], env)))),
).pipe(Command.withDescription("Empty the app's database and apply the migrations"))

const db = Command.make("db").pipe(
  Command.withDescription("The stage's Postgres"),
  Command.withSubcommands([dbPsql, dbReset]),
)

const dev = Command.make("dev", {}, () => alchemy("dev")).pipe(
  Command.withDescription(
    "Start Postgres, apply the migrations and run the server in watch mode until Ctrl-C; the container keeps running",
  ),
  Command.withSubcommands([down, run, db]),
)

// What follows these commands passes on as typed, flags included; a leading `--help` stays theirs.
const passthrough = [["run"], ["db", "psql"]]

const ownArguments = ["--", "--help", "-h"]

const withOperands = (argv: ReadonlyArray<string>) =>
  Array.findFirst(passthrough, (words) => Array.every(words, (word, index) => argv[index] === word)).pipe(
    Option.filter((words) => !Array.contains(ownArguments, argv[words.length])),
    Option.match({
      onNone: () => argv,
      onSome: (words) => [...words, "--", ...argv.slice(words.length)],
    }),
  )

const services = Layer.mergeAll(CliConfig.layer({ builtIns: [GlobalFlag.Help] }), stateStore).pipe(
  Layer.provideMerge(NodeServices.layer),
)

Effect.gen(function* () {
  const argv = yield* (yield* Stdio.Stdio).args
  yield* Command.runWith(dev, { version: "1.0.0" })(withOperands(argv))
}).pipe(Effect.provide(services), NodeRuntime.runMain)
