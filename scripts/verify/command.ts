import { Cause, Console, Deferred, Duration, Effect, FileSystem, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { basename } from "node:path"
import { fileURLToPath } from "node:url"

/** Everything the run's commands print. */
export const logPath = fileURLToPath(new URL("../../dist/verify.log", import.meta.url))

export class StepFailed extends Schema.TaggedError<StepFailed>()("StepFailed", { message: Schema.String }) {}

/** Prints one line when `effect` is done: what it did and how long it took, or why it failed. */
export const step = <A, E, R>(name: string, effect: Effect.Effect<A, E, R>) =>
  Effect.timed(effect).pipe(
    Effect.tap(([took]) => Console.log(`PASS ${name} (${Duration.toSeconds(took).toFixed(1)} s)`)),
    Effect.map(([, result]) => result),
    Effect.tapCause((cause) =>
      Console.log(
        `FAIL ${name}\n${Cause.prettyErrors(cause)
          .map((error) => error.message)
          .join("\n")
          .replaceAll(/^/gm, "  ")}`,
      ),
    ),
  )

export interface CommandOptions {
  readonly cwd: string
  readonly env?: Record<string, string>
}

const label = (executable: string, args: ReadonlyArray<string>) => [basename(executable), ...args].join(" ")

const exited = (code: number, output: string) =>
  new StepFailed({ message: `exit code ${code}\n${output.trimEnd().split("\n").slice(-100).join("\n")}` })

const spawn = Effect.fn("spawn")(function* (
  executable: string,
  args: ReadonlyArray<string>,
  { cwd, env }: CommandOptions,
) {
  const fs = yield* FileSystem.FileSystem
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const log = (text: string) => fs.writeFileString(logPath, text, { flag: "a" })
  yield* log(`\n$ ${label(executable, args)}\n`)
  const { all, exitCode } = yield* spawner.spawn(
    ChildProcess.make(executable, args, {
      cwd,
      env: { NO_COLOR: "1", FORCE_COLOR: "0", ...env },
      extendEnv: true,
      stdin: "ignore",
    }),
  )
  return { exitCode, output: all.pipe(Stream.decodeText(), Stream.tap(log)) }
})

/** Runs a command that must exit 0 and returns what it printed. */
export const capture = Effect.fn("capture")(function* (
  executable: string,
  args: ReadonlyArray<string>,
  options: CommandOptions,
) {
  const command = yield* spawn(executable, args, options)
  const output = yield* Stream.mkString(command.output)
  const code = yield* command.exitCode
  return code === 0 ? output.trim() : yield* exited(code, output)
}, Effect.scoped)

/** `capture`, as a step named by the command. */
export const run = (executable: string, args: ReadonlyArray<string>, options: CommandOptions) =>
  step(label(executable, args), capture(executable, args, options))

/** Starts a command that runs until the scope closes, and returns the group of `ready` once it prints that. */
export const start = (
  executable: string,
  args: ReadonlyArray<string>,
  options: CommandOptions & { readonly ready: RegExp },
) =>
  step(
    label(executable, args),
    Effect.gen(function* () {
      const command = yield* spawn(executable, args, options)
      const answer = yield* Deferred.make<string, StepFailed>()
      let output = ""
      yield* command.output.pipe(
        Stream.runForEach((text) => {
          output += text
          const found = options.ready.exec(output)?.[1]
          return found === undefined ? Effect.void : Deferred.succeed(answer, found)
        }),
        Effect.andThen(command.exitCode),
        Effect.flatMap((code) => Deferred.fail(answer, exited(code, output))),
        Effect.forkScoped,
      )
      return yield* Deferred.await(answer).pipe(
        Effect.timeoutOrElse({
          duration: "3 minutes",
          orElse: () => new StepFailed({ message: `not ready after 3 minutes\n${output}` }),
        }),
      )
    }),
  )
