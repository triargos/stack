import { Duration, Effect, FileSystem, Path, Schedule, Schema } from "effect"
import { HttpClient } from "effect/http"
import { createServer } from "node:net"
import { isDeepStrictEqual } from "node:util"
import { runCommand, startCommand } from "./command.ts"
import { CheckFailedError, exitedZero, lastLines, type Check } from "./scenario.ts"

/** Runs a command in the app root and passes when it exits 0. */
export const commandSucceeds = (executable: string, args: ReadonlyArray<string>): Check => ({
  name: `${executable} ${args.join(" ")}`,
  run: (app) =>
    runCommand(app.directory, executable, args).pipe(
      Effect.flatMap((result) => exitedZero(executable, result)),
    ),
})

// CI sets pnpm's frozen-lockfile default; a fresh app has no lockfile yet.
export const install = commandSucceeds("pnpm", ["install", "--no-frozen-lockfile", "--reporter=append-only"])

/** Passes when `pnpm typecheck` exits 0 and ran in every one of `packageDirectories`. */
export const typecheck = (packageDirectories: ReadonlyArray<string>): Check => ({
  name: `pnpm typecheck in ${packageDirectories.join(", ")}`,
  run: (app) =>
    Effect.gen(function* () {
      const result = yield* runCommand(app.directory, "pnpm", ["typecheck"])
      yield* exitedZero("pnpm typecheck", result)
      const ran = new Set([...result.output.matchAll(/^(\S+) typecheck\$/gm)].map((match) => match[1]))
      const missed = packageDirectories.filter((directory) => !ran.has(directory))
      if (missed.length > 0) {
        return yield* new CheckFailedError({ detail: `did not run in ${missed.join(", ")}` })
      }
    }),
})

/** A file that breaks exactly `rules`, written into the app for one run of a root script. */
export interface Violation {
  readonly script: "lint" | "typecheck"
  /** Relative to the app root */
  readonly file: string
  readonly source: string
  /** As the script prints them: `anti-slop(no-instanceof)`, `effect(floatingEffect)`, `TS2345` */
  readonly rules: ReadonlyArray<string>
}

const lintError = /^\S+:\d+:\d+: .* \[Error\/(\S+\(\S+\))\]$/gm
const typecheckError = /: error (TS\d+): .*?(effect\(\w+\))?$/gm

/** oxlint picks its output format from the environment (annotations on GitHub Actions), so the check names one. */
const scriptArguments = {
  lint: ["lint", "--format", "unix"],
  typecheck: ["typecheck"],
} as const

const reportedRules = (script: Violation["script"], output: string) =>
  script === "lint"
    ? [...output.matchAll(lintError)].map((match) => match[1] ?? "")
    : [...output.matchAll(typecheckError)].map((match) => match[2] ?? match[1] ?? "")

/** Passes when `pnpm <script>` fails with errors from exactly `violation.rules` once the file is in place. */
export const rejects = (violation: Violation): Check => ({
  name: `pnpm ${violation.script} rejects ${violation.file} with ${violation.rules.join(", ")}`,
  run: (app) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const file = path.join(app.directory, violation.file)
      yield* fs.makeDirectory(path.dirname(file), { recursive: true })
      yield* Effect.acquireRelease(fs.writeFileString(file, violation.source), () =>
        fs.remove(file).pipe(Effect.orDie),
      )
      const result = yield* runCommand(app.directory, "pnpm", scriptArguments[violation.script])
      const reported = [...new Set(reportedRules(violation.script, result.output))].sort()
      if (result.exitCode === 0 || !isDeepStrictEqual(reported, [...violation.rules].sort())) {
        return yield* new CheckFailedError({
          detail: `exited ${result.exitCode}, reported: ${reported.join(", ") || "nothing"}\n${lastLines(result.output)}`,
        })
      }
    }).pipe(Effect.scoped),
})

const gitIdentity = {
  GIT_AUTHOR_NAME: "verify",
  GIT_AUTHOR_EMAIL: "verify@localhost",
  GIT_COMMITTER_NAME: "verify",
  GIT_COMMITTER_EMAIL: "verify@localhost",
}

/**
 * Commits the app as `main`, then passes when `pnpm integrity` fails with `finding` once the file is in place.
 * Leaves the app a git repository, so it runs last.
 */
export const integrityRejects = (change: {
  readonly file: string
  readonly source: string
  readonly finding: string
}): Check => ({
  name: `pnpm integrity rejects ${change.file} with ${change.finding}`,
  run: (app) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      for (const args of [
        ["init", "--initial-branch=main"],
        ["add", "--all"],
        ["commit", "--quiet", "-m", "base"],
      ]) {
        yield* exitedZero(`git ${args[0]}`, yield* runCommand(app.directory, "git", args, gitIdentity))
      }
      const file = path.join(app.directory, change.file)
      yield* Effect.acquireRelease(fs.writeFileString(file, change.source), () =>
        fs.remove(file).pipe(Effect.orDie),
      )
      const result = yield* runCommand(app.directory, "pnpm", ["integrity"])
      if (result.exitCode !== 1 || !result.output.includes(change.finding)) {
        return yield* new CheckFailedError({ detail: `exited ${result.exitCode}\n${result.output}` })
      }
    }).pipe(Effect.scoped),
})

const PackageManifest = Schema.fromJsonString(
  Schema.Struct({ dependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)) }),
)

/** Passes when the package's `@repo/*` dependencies are exactly `expected`. */
export const workspaceDependencies = (packageDirectory: string, expected: ReadonlyArray<string>): Check => ({
  name: `${packageDirectory} depends on ${expected.length === 0 ? "no workspace package" : expected.join(", ")}`,
  run: (app) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const text = yield* fs.readFileString(path.join(app.directory, packageDirectory, "package.json"))
      const manifest = yield* Schema.decodeUnknownEffect(PackageManifest)(text).pipe(
        Effect.mapError((issue) => new CheckFailedError({ detail: String(issue) })),
      )
      const actual = Object.keys(manifest.dependencies ?? {})
        .filter((name) => name.startsWith("@repo/"))
        .sort()
      if (!isDeepStrictEqual(actual, [...expected].sort())) {
        return yield* new CheckFailedError({ detail: `found: ${actual.join(", ") || "none"}` })
      }
    }),
})

// Binds every address, as the app does: a port free on 127.0.0.1 alone can be taken on ::.
const freePort = Effect.callback<number>((resume) => {
  const server = createServer()
  server.listen(0, () => {
    const address = server.address()
    const port = typeof address === "object" && address !== null ? address.port : 0
    server.close(() => resume(Effect.succeed(port)))
  })
})

const startupTimeout = Duration.seconds(30)

/** Starts the app with `pnpm start` on a free port and passes when `GET path` answers 200 with `expectedBody`. */
export const serverAnswers = (path: string, expectedBody: unknown): Check => ({
  name: `pnpm start, then GET ${path} answers ${JSON.stringify(expectedBody)}`,
  run: (app) =>
    Effect.gen(function* () {
      const port = yield* freePort
      const server = yield* startCommand(app.directory, "pnpm", ["start"], { PORT: String(port) })
      const serverExited = server.exitCode.pipe(
        Effect.flatMap((code) => new CheckFailedError({ detail: `server exited ${code} before answering` })),
      )
      const firstAnswer = HttpClient.get(`http://127.0.0.1:${port}${path}`).pipe(
        Effect.retry({
          while: (error) => error.reason._tag === "TransportError",
          schedule: Schedule.spaced("250 millis"),
        }),
        Effect.flatMap((response) => response.json),
        Effect.mapError((error) => new CheckFailedError({ detail: error.message })),
      )
      const body = yield* Effect.raceFirst(firstAnswer, serverExited).pipe(
        Effect.timeoutOrElse({
          duration: startupTimeout,
          orElse: () =>
            new CheckFailedError({ detail: `no answer within ${Duration.format(startupTimeout)}` }),
        }),
      )
      if (!isDeepStrictEqual(body, expectedBody)) {
        return yield* new CheckFailedError({ detail: `answered ${JSON.stringify(body)}` })
      }
    }).pipe(Effect.scoped),
})
