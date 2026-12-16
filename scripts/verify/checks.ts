import { Duration, Effect, FileSystem, Path, Schedule, Schema } from "effect"
import { HttpClient } from "effect/http"
import { createServer } from "node:net"
import { isDeepStrictEqual } from "node:util"
import { runCommand, startCommand } from "./command.ts"
import { CheckFailedError, exitedZero, type Check } from "./scenario.ts"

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

const freePort = Effect.callback<number>((resume) => {
  const server = createServer()
  server.listen(0, "127.0.0.1", () => {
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
