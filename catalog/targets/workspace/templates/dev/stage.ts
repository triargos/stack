import {
  Array,
  Data,
  Effect,
  FileSystem,
  Match,
  Option,
  Predicate,
  Redacted,
  Record,
  Schedule,
  Schema,
  String,
} from "effect"
import { CliError } from "effect/cli"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import * as os from "node:os"

/** The folder that holds `path`. */
const parent = (path: string) => String.replace(path, /\/[^/]+$/, "")

/** The checkout's root: this file sits in its `dev/`. */
export const repoRoot = parent(import.meta.dirname)

/** This checkout's files that no other checkout shares, ignored by git. */
export const local = `${repoRoot}/.dev`

/** Why a dev command stopped, in one line for the person who ran it. */
export class DevError extends Schema.TaggedError<DevError, { readonly brand: unique symbol }>()("DevError", {
  message: Schema.String,
}) {
  override get [CliError.userMessage]() {
    return this.message
  }
}

const cannotRun = (command: string, args: ReadonlyArray<string>, reason: string) =>
  DevError.make({ message: `Cannot run \`${Array.join([command, ...args], " ")}\`: ${reason}` })

export type Env = Readonly<Record<string, string | Redacted.Redacted>>

export interface RunOptions {
  readonly env?: Env
  readonly cwd?: string
}

const signals = Record.fromEntries(Record.toEntries(os.constants.signals))

const signalNumber = (signal: string) => Option.getOrElse(Record.get(signals, signal), () => 0)

const reveal = (env: Env) =>
  Record.map(env, (value) => (Redacted.isRedacted(value) ? Redacted.value(value) : value))

const childProcess = (command: string, args: ReadonlyArray<string>, options: RunOptions) =>
  ChildProcess.make(command, args, {
    env: reveal(options.env ?? {}),
    extendEnv: true,
    cwd: options.cwd ?? repoRoot,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
    forceKillAfter: "20 seconds",
  })

/**
 * Runs `command` on this process's terminal and returns its exit code, which also becomes this process's. Ctrl-C
 * reaches the child by itself; one that still runs 2 s after an interruption gets SIGINT, and SIGKILL 20 s later.
 */
export const attached = (command: string, args: ReadonlyArray<string>, options: RunOptions = {}) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(childProcess(command, args, options))

    const code = yield* handle.exitStatus.pipe(
      Effect.map(
        Match.valueTags({
          Exited: (exited) => Number(exited.code),
          // A shell's convention: 128 plus the signal's number.
          Signaled: ({ signal }) => 128 + signalNumber(signal),
        }),
      ),
      Effect.onInterrupt(() =>
        handle.exitCode.pipe(
          Effect.timeoutOrElse({
            duration: "2 seconds",
            orElse: () => handle.kill({ killSignal: "SIGINT", forceKillAfter: "20 seconds" }),
          }),
          Effect.ignore,
        ),
      ),
    )

    // `Command.runWith` returns void: the child's code becomes the process's here.
    yield* Effect.sync(() => {
      process.exitCode = code
    })

    return code
  }).pipe(
    Effect.scoped,
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(
        cannotRun(
          command,
          args,
          Predicate.isTagged(error.reason, "NotFound") ? "no such command or directory" : error.message,
        ),
      ),
    ),
  )

/** `attached`, failing unless the command exits 0. */
export const checked = (command: string, args: ReadonlyArray<string>, options: RunOptions = {}) =>
  attached(command, args, options).pipe(
    Effect.filterOrFail(
      (code) => code === 0,
      (code) => cannotRun(command, args, `exit code ${code}`),
    ),
    Effect.asVoid,
  )

/** The command's standard output, trimmed; its errors go to this process's. */
export const capture = (command: string, args: ReadonlyArray<string>, options: RunOptions = {}) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner

    const output = yield* spawner.string(
      ChildProcess.make(command, args, {
        env: reveal(options.env ?? {}),
        extendEnv: true,
        cwd: options.cwd ?? repoRoot,
        stderr: "inherit",
        forceKillAfter: "5 seconds",
      }),
    )

    return String.trim(output)
  }).pipe(Effect.catchTag("PlatformError", (error) => Effect.fail(cannotRun(command, args, error.message))))

// Signal 0 only checks that the process exists; it throws once the process is gone.
const isAlive = (pid: number) =>
  Effect.isSuccess(Effect.try({ try: () => process.kill(pid, 0), catch: () => "gone" }))

// What a pid file says to a process that wants to hold it.
type PidFile = Data.TaggedEnum<{
  Absent: {}
  Running: { readonly pid: string }
  Stale: { readonly pid: string }
}>

const PidFile = Data.taggedEnum<PidFile>()

class HeldError extends Schema.TaggedError<HeldError, { readonly brand: unique symbol }>()("HeldError", {
  pid: Schema.String,
}) {}

/**
 * One process at a time holds `file`, for the caller's scope. A file left by a killed holder is taken over once its
 * process is gone.
 */
const holdPidFile = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const self = `${process.pid}`

    const found = fs.writeFileString(file, self, { flag: "wx" }).pipe(
      Effect.as(PidFile.Absent()),
      Effect.catchReason("PlatformError", "AlreadyExists", () =>
        Effect.flatMap(fs.readFileString(file), (pid) =>
          Effect.map(isAlive(Number(pid)), (alive) =>
            alive ? PidFile.Running({ pid }) : PidFile.Stale({ pid }),
          ),
        ),
      ),
    )

    const claim = Effect.flatMap(
      found,
      PidFile.$match({
        Absent: () => Effect.void,
        Stale: () => fs.writeFileString(file, self),
        Running: ({ pid }) => Effect.fail(HeldError.make({ pid })),
      }),
    )

    yield* fs.makeDirectory(parent(file), { recursive: true })
    yield* Effect.acquireRelease(claim, () => fs.remove(file).pipe(Effect.ignore))
  })

/** Holds `file` for the caller's scope, waiting up to 3 minutes for another process to let go of it. */
export const exclusive = (file: string) =>
  holdPidFile(file).pipe(
    Effect.retry({ while: Predicate.isTagged("HeldError"), schedule: Schedule.spaced("500 millis") }),
    Effect.timeoutOrElse({
      duration: "3 minutes",
      orElse: () =>
        Effect.fail(DevError.make({ message: `${file} is held by another process for 3 minutes` })),
    }),
  )

const pidFile = `${local}/dev.pid`

/** The process of the `pnpm dev` that runs in this checkout, if one does. */
export const runningPid = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const pid = yield* fs.readFileString(pidFile).pipe(Effect.option)

  if (Option.isNone(pid)) {
    return Option.none<string>()
  }

  return (yield* isAlive(Number(pid.value))) ? pid : Option.none<string>()
})

/** One `pnpm dev` per checkout, for the caller's scope: a second would fail on the app's database and route. */
export const holdStage = holdPidFile(pidFile).pipe(
  Effect.catchTag("HeldError", ({ pid }) =>
    Effect.fail(
      DevError.make({
        message: `\`pnpm dev\` already runs in this checkout (process ${pid}): stop it first.`,
      }),
    ),
  ),
)
