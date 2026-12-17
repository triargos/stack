import { Console, Effect, FileSystem, Path, Result, Schema } from "effect"
import type { HttpClient } from "effect/http"
import type { PlatformError } from "effect/PlatformError"
import type { ChildProcessSpawner } from "effect/process"
import { runStackEffect, type CommandResult } from "./command.ts"
import { Postgres } from "./postgres.ts"
import { VerifyRun } from "./verify-run.ts"

export interface GeneratedApp {
  readonly directory: string
  /** Variables for commands that reach the app's database: `DATABASE_URL` */
  readonly environment: Record<string, string>
}

export class CheckFailedError extends Schema.TaggedError<CheckFailedError>()("CheckFailedError", {
  detail: Schema.String,
}) {}

export type CheckServices =
  | VerifyRun
  | Postgres
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient

export interface Check {
  readonly name: string
  readonly run: (app: GeneratedApp) => Effect.Effect<void, CheckFailedError | PlatformError, CheckServices>
}

/** `create` with flags only, then each `add` in order, then the checks in the generated app. */
export interface Scenario {
  readonly name: string
  /** Flags after `create <name>`, at least one `--target` */
  readonly create: ReadonlyArray<string>
  /** Flags of each `add` */
  readonly adds: ReadonlyArray<ReadonlyArray<string>>
  readonly checks: ReadonlyArray<Check>
}

/** The end of a command's output, for a FAIL line. */
export const lastLines = (output: string) => output.trimEnd().split("\n").slice(-25).join("\n")

export const exitedZero = (label: string, result: CommandResult) =>
  result.exitCode === 0
    ? Effect.void
    : new CheckFailedError({ detail: `${label} exited ${result.exitCode}\n${lastLines(result.output)}` })

const create = (scenario: Scenario): Check => ({
  name: `stack-effect create ${scenario.create.join(" ")}`,
  run: () =>
    Effect.gen(function* () {
      const run = yield* VerifyRun
      const result = yield* runStackEffect(run.directory, [
        "create",
        scenario.name,
        "--root",
        run.directory,
        "--yes",
        "--package-manager",
        "pnpm",
        "--typescript",
        "7",
        "--no-git",
        "--catalog",
        `stack=${run.catalogUrl}`,
        ...scenario.create,
      ])
      yield* exitedZero("create", result)
    }),
})

export const add = (flags: ReadonlyArray<string>): Check => ({
  name: `stack-effect add ${flags.join(" ")}`,
  run: (app) =>
    runStackEffect(app.directory, ["add", "--yes", ...flags]).pipe(
      Effect.flatMap((result) => exitedZero("add", result)),
    ),
})

const report = (scenario: string, outcome: "PASS" | "FAIL" | "SKIP", check: string, detail = "") =>
  Console.log(
    `${outcome} [${scenario}] ${check}${detail === "" ? "" : `\n  ${detail.replaceAll("\n", "\n  ")}`}`,
  )

/** Runs every step in order and stops at the first failure, reporting the rest as SKIP. */
export const runScenario = Effect.fn("runScenario")(function* (scenario: Scenario) {
  const run = yield* VerifyRun
  const path = yield* Path.Path
  const postgres = yield* Postgres
  // A database per scenario, named after it, so no app sees another's tables.
  const databaseUrl = yield* postgres.createDatabase(scenario.name)
  const app: GeneratedApp = {
    directory: path.join(run.directory, scenario.name),
    environment: { DATABASE_URL: databaseUrl },
  }
  const steps: ReadonlyArray<Check> = [create(scenario), ...scenario.adds.map(add), ...scenario.checks]
  let failed = false
  for (const step of steps) {
    if (failed) {
      yield* report(scenario.name, "SKIP", step.name)
      continue
    }
    const result = yield* Effect.result(step.run(app))
    if (Result.isSuccess(result)) {
      yield* report(scenario.name, "PASS", step.name)
    } else {
      failed = true
      const detail =
        result.failure._tag === "CheckFailedError" ? result.failure.detail : result.failure.message
      yield* report(scenario.name, "FAIL", step.name, detail)
    }
  }
  return { scenario: scenario.name, passed: !failed }
})
