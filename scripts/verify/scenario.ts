import { Console, Effect, FileSystem, Path, Result, Schema } from "effect"
import type { HttpClient } from "effect/http"
import type { PlatformError } from "effect/PlatformError"
import type { ChildProcessSpawner } from "effect/process"
import { runStackEffect, type CommandResult } from "./command.ts"
import { Postgres } from "./postgres.ts"
import { VerifyRun } from "./verify-run.ts"

export interface GeneratedApp {
  readonly directory: string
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

export interface Scenario {
  readonly name: string
  /** The verify run's own Postgres, handed to every check as `DATABASE_URL`, or the app's `pnpm dev` stack. */
  readonly database: "verify" | "pnpm dev"
  readonly create: ReadonlyArray<string>
  readonly adds: ReadonlyArray<ReadonlyArray<string>>
  readonly checks: ReadonlyArray<Check>
}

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

const verifyDatabase = (name: string) =>
  Effect.gen(function* () {
    const postgres = yield* Postgres
    return { DATABASE_URL: yield* postgres.createDatabase(name) }
  })

export const runScenario = Effect.fn("runScenario")(function* (scenario: Scenario) {
  const run = yield* VerifyRun
  const path = yield* Path.Path
  const app: GeneratedApp = {
    directory: path.join(run.directory, scenario.name),
    environment: scenario.database === "verify" ? yield* verifyDatabase(scenario.name) : {},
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
