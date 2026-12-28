import { Duration, Effect, FileSystem, Path, Schedule, Schema } from "effect"
import { HttpClient, HttpClientRequest, type HttpClientResponse } from "effect/http"
import { createServer } from "node:net"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { notesPageRoundTripAt, pagesShow } from "./browser.ts"
import { runCommand, startCommand } from "./command.ts"
import { CheckFailedError, exitedZero, lastLines, type Check, type GeneratedApp } from "./scenario.ts"

export const commandSucceeds = (executable: string, args: ReadonlyArray<string>): Check => ({
  name: `${executable} ${args.join(" ")}`,
  run: (app) =>
    runCommand(app.directory, executable, args, app.environment).pipe(
      Effect.flatMap((result) => exitedZero(executable, result)),
    ),
})

// CI sets pnpm's frozen-lockfile default; a fresh app has no lockfile yet.
export const install = commandSucceeds("pnpm", ["install", "--no-frozen-lockfile", "--reporter=append-only"])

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

/** Writes `source` to `file` in the app until the scope closes. */
const writeUntilClosed = (app: GeneratedApp, file: string, source: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const absolute = path.join(app.directory, file)
    yield* fs.makeDirectory(path.dirname(absolute), { recursive: true })
    yield* Effect.acquireRelease(fs.writeFileString(absolute, source), () =>
      fs.remove(absolute).pipe(Effect.orDie),
    )
    return absolute
  })

export const copyFixture = (name: string): Check => ({
  name: `copy fixture ${name}`,
  run: (app) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const source = fileURLToPath(new URL(`fixtures/${name}`, import.meta.url))
      yield* fs.copy(source, app.directory, { overwrite: true })
    }),
})

export interface Violation {
  readonly script: "lint" | "typecheck"
  readonly file: string
  readonly source: string
  readonly rules: ReadonlyArray<string>
}

const lintError = /^\S+:\d+:\d+: .* \[Error\/(\S+\(\S+\))\]$/gm
const typecheckError = /: error (TS\d+): .*?(effect\(\w+\))?$/gm

/** Vite+'s oxlint picks its output format from the environment (annotations on GitHub Actions), so the check names one. */
const scriptArguments = {
  lint: ["lint", "--format", "unix"],
  typecheck: ["typecheck"],
} as const

const reportedRules = (script: Violation["script"], output: string) =>
  script === "lint"
    ? [...output.matchAll(lintError)].map((match) => match[1] ?? "")
    : [...output.matchAll(typecheckError)].map((match) => match[2] ?? match[1] ?? "")

export const rejects = (violation: Violation): Check => ({
  name: `pnpm ${violation.script} rejects ${violation.file} with ${violation.rules.join(", ")}`,
  run: (app) =>
    Effect.gen(function* () {
      yield* writeUntilClosed(app, violation.file, violation.source)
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

/** Commits the app as it is on `main`, the base that `pnpm integrity` compares with. */
const commitAsMain = (app: GeneratedApp) =>
  Effect.forEach(
    [
      ["init", "--initial-branch=main"],
      ["add", "--all"],
      // The machine's git config may sign commits through an agent that is not there.
      ["-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "base"],
    ],
    (args) =>
      runCommand(app.directory, "git", args, gitIdentity).pipe(
        Effect.flatMap((result) => exitedZero(`git ${args[0]}`, result)),
      ),
    { discard: true },
  )

export const integrityRejects = (change: {
  readonly file: string
  readonly source: string
  readonly finding: string
}): Check => ({
  name: `pnpm integrity rejects ${change.file} with ${change.finding}`,
  run: (app) =>
    Effect.gen(function* () {
      yield* commitAsMain(app)
      yield* writeUntilClosed(app, change.file, change.source)
      const result = yield* runCommand(app.directory, "pnpm", ["integrity"])
      if (result.exitCode !== 1 || !result.output.includes(change.finding)) {
        return yield* new CheckFailedError({ detail: `exited ${result.exitCode}\n${result.output}` })
      }
    }).pipe(Effect.scoped),
})

const HookCommand = Schema.Struct({ command: Schema.String })

const ClaudeSettings = Schema.fromJsonString(
  Schema.Struct({
    hooks: Schema.Struct({
      PostToolUse: Schema.Array(Schema.Struct({ hooks: Schema.Array(HookCommand) })),
      Stop: Schema.Array(Schema.Struct({ hooks: Schema.Array(HookCommand) })),
    }),
  }),
)

type ClaudeHookEvent = "PostToolUse" | "Stop"

/** Runs the app's Claude Code hook for `event` from `.claude/settings.json`, as Claude Code does: through a shell. */
const runClaudeHook = (app: GeneratedApp, event: ClaudeHookEvent) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const text = yield* fs.readFileString(path.join(app.directory, ".claude", "settings.json"))
    const settings = yield* Schema.decodeUnknownEffect(ClaudeSettings)(text).pipe(
      Effect.mapError((issue) => new CheckFailedError({ detail: String(issue) })),
    )
    const command = settings.hooks[event][0]?.hooks[0]?.command
    if (command === undefined) {
      return yield* new CheckFailedError({ detail: `no ${event} hook in .claude/settings.json` })
    }
    return yield* runCommand(app.directory, "sh", ["-c", command], { CLAUDE_PROJECT_DIR: app.directory })
  })

export const claudeEditHookFormats = (change: {
  readonly file: string
  readonly source: string
  readonly formatted: string
}): Check => ({
  name: `Claude's PostToolUse hook formats ${change.file}`,
  run: (app) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const file = yield* writeUntilClosed(app, change.file, change.source)
      const result = yield* runClaudeHook(app, "PostToolUse")
      const after = yield* fs.readFileString(file)
      if (result.exitCode !== 0 || after !== change.formatted) {
        return yield* new CheckFailedError({
          detail: `exited ${result.exitCode}, left ${JSON.stringify(after)}\n${lastLines(result.output)}`,
        })
      }
    }).pipe(Effect.scoped),
})

export const claudeStopHookRejects = (change: {
  readonly file: string
  readonly source: string
  readonly rule: string
}): Check => ({
  name: `Claude's Stop hook rejects ${change.file} with ${change.rule}`,
  run: (app) =>
    Effect.gen(function* () {
      yield* writeUntilClosed(app, change.file, change.source)
      const result = yield* runClaudeHook(app, "Stop")
      if (result.exitCode !== 2 || !result.output.includes(change.rule)) {
        return yield* new CheckFailedError({
          detail: `exited ${result.exitCode}\n${lastLines(result.output)}`,
        })
      }
    }).pipe(Effect.scoped),
})

const PackageManifest = Schema.fromJsonString(
  Schema.Struct({ dependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)) }),
)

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

const failWith = (error: { readonly message: string }) => new CheckFailedError({ detail: error.message })

const startServer = Effect.fn("startServer")(function* (app: GeneratedApp) {
  const port = yield* freePort
  const server = yield* startCommand(app.directory, "pnpm", ["start"], {
    ...app.environment,
    PORT: String(port),
  })
  const exited = server.exitCode.pipe(
    Effect.flatMap((code) => new CheckFailedError({ detail: `server exited ${code} before answering` })),
  )
  return { url: (path: string) => `http://127.0.0.1:${port}${path}`, exited }
})

type StartedServer = Effect.Success<ReturnType<typeof startServer>>

const firstAnswer = (server: StartedServer, path: string) =>
  HttpClient.get(server.url(path)).pipe(
    Effect.retry({
      while: (error) => error.reason._tag === "TransportError",
      schedule: Schedule.spaced("250 millis"),
    }),
    Effect.mapError(failWith),
    (answer) => Effect.raceFirst(answer, server.exited),
    Effect.timeoutOrElse({
      duration: startupTimeout,
      orElse: () => new CheckFailedError({ detail: `no answer within ${Duration.format(startupTimeout)}` }),
    }),
  )

const jsonWithStatus = (response: HttpClientResponse.HttpClientResponse, status: number) =>
  Effect.gen(function* () {
    const body = yield* response.json.pipe(Effect.mapError(failWith))
    if (response.status !== status) {
      return yield* new CheckFailedError({ detail: `answered ${response.status} ${JSON.stringify(body)}` })
    }
    return body
  })

export const serverAnswers = (path: string, expectedBody: unknown): Check => ({
  name: `pnpm start, then GET ${path} answers ${JSON.stringify(expectedBody)}`,
  run: (app) =>
    Effect.gen(function* () {
      const server = yield* startServer(app)
      const response = yield* firstAnswer(server, path)
      const body = yield* jsonWithStatus(response, 200)
      if (!isDeepStrictEqual(body, expectedBody)) {
        return yield* new CheckFailedError({ detail: `answered ${JSON.stringify(body)}` })
      }
    }).pipe(Effect.scoped),
})

const NoteBody = Schema.Struct({
  noteId: Schema.String,
  text: Schema.String,
  createdBy: Schema.String,
  createdAt: Schema.String,
})

const decode =
  <S extends Schema.Top & { readonly DecodingServices: never }>(schema: S) =>
  (body: unknown) =>
    Schema.decodeUnknownEffect(schema)(body).pipe(Effect.mapError(failWith))

/** POST /api/notes answers the new note under the dev user, and GET /api/notes lists it unchanged. */
export const notesRoundTripAt = (url: (path: string) => string) =>
  Effect.gen(function* () {
    const text = `Buy milk ${Date.now()}`
    const created = yield* HttpClientRequest.post(url("/api/notes")).pipe(
      HttpClientRequest.bodyJsonUnsafe({ text }),
      HttpClient.execute,
      Effect.mapError(failWith),
      Effect.flatMap((response) => jsonWithStatus(response, 201)),
      Effect.flatMap(decode(NoteBody)),
    )
    const notes = yield* HttpClient.get(url("/api/notes")).pipe(
      Effect.mapError(failWith),
      Effect.flatMap((response) => jsonWithStatus(response, 200)),
      Effect.flatMap(decode(Schema.Array(NoteBody))),
    )
    const listed = notes.find((note) => note.noteId === created.noteId)
    if (created.text !== text || created.createdBy !== "dev-user" || !isDeepStrictEqual(listed, created)) {
      return yield* new CheckFailedError({
        detail: `created ${JSON.stringify(created)}, listed ${JSON.stringify(notes)}`,
      })
    }
  })

export const notesRoundTrip: Check = {
  name: "pnpm start, then POST /api/notes answers the new note and GET /api/notes lists it",
  run: (app) =>
    Effect.gen(function* () {
      const server = yield* startServer(app)
      yield* firstAnswer(server, "/api/health")
      yield* notesRoundTripAt(server.url)
    }).pipe(Effect.scoped),
}

/** Checks the pages of the running server: one process, serving the API and the web app that `pnpm build` left. */
const inServedApp = (name: string, use: (url: string) => Effect.Effect<void, CheckFailedError>): Check => ({
  name: `pnpm start, then in Chromium ${name}`,
  run: (app) =>
    Effect.gen(function* () {
      const server = yield* startServer(app)
      yield* firstAnswer(server, "/api/health")
      yield* use(server.url(""))
    }).pipe(Effect.scoped),
})

export const serverServesPages = (headings: Record<string, string>) =>
  inServedApp(
    Object.entries(headings)
      .map(([path, heading]) => `${path} shows "${heading}"`)
      .join(", "),
    (url) => pagesShow(url, headings),
  )

export const serverServesNotesPage = inServedApp("/notes creates a note and lists it", notesPageRoundTripAt)
