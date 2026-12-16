import { Effect, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { fileURLToPath } from "node:url"
import { VerifyRun } from "./verify-run.ts"

export interface CommandResult {
  readonly exitCode: number
  readonly output: string
}

const stackEffectBinary = fileURLToPath(new URL("../../node_modules/.bin/stack-effect", import.meta.url))

const environment = (run: VerifyRun["Service"], extra: Record<string, string>) => ({
  // A fresh catalog cache per run, so a rebuilt catalog is never served from an old cache.
  XDG_CACHE_HOME: `${run.directory}/cache`,
  NO_COLOR: "1",
  FORCE_COLOR: "0",
  ...extra,
})

/** Stdin is closed, so a command that prompts fails instead of waiting. */
const command = (
  run: VerifyRun["Service"],
  directory: string,
  executable: string,
  args: ReadonlyArray<string>,
  env: Record<string, string>,
) =>
  ChildProcess.make(executable, args, {
    cwd: directory,
    env: environment(run, env),
    extendEnv: true,
    stdin: "ignore",
  })

/** Runs a command to its end; its output goes to the run log. */
export const runCommand = Effect.fn("runCommand")(function* (
  directory: string,
  executable: string,
  args: ReadonlyArray<string>,
  env: Record<string, string> = {},
) {
  const run = yield* VerifyRun
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const handle = yield* spawner.spawn(command(run, directory, executable, args, env))
  const output = yield* handle.all.pipe(Stream.decodeText(), Stream.mkString)
  const exitCode = yield* handle.exitCode
  yield* run.log(`\n$ (${directory}) ${executable} ${args.join(" ")}\n[exit ${exitCode}]\n${output}`)
  return { exitCode, output }
}, Effect.scoped)

/** Starts a long-running command; it is killed with its process group when the scope closes. */
export const startCommand = Effect.fn("startCommand")(function* (
  directory: string,
  executable: string,
  args: ReadonlyArray<string>,
  env: Record<string, string> = {},
) {
  const run = yield* VerifyRun
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  yield* run.log(`\n$ (${directory}) ${executable} ${args.join(" ")} &\n`)
  const handle = yield* spawner.spawn(command(run, directory, executable, args, env))
  yield* handle.all.pipe(Stream.decodeText(), Stream.runForEach(run.log), Effect.forkScoped)
  return handle
})

export const runStackEffect = (directory: string, args: ReadonlyArray<string>) =>
  runCommand(directory, stackEffectBinary, args)
