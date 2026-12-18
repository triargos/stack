import { NodeHttpClient } from "@effect/platform-node"
import { Deferred, Duration, Effect, FileSystem, Path, Ref, String } from "effect"
import type { PlatformError } from "effect/PlatformError"
import { notesRoundTripAt } from "./checks.ts"
import { runCommand, startCommand } from "./command.ts"
import { CheckFailedError, exitedZero, type Check, type GeneratedApp } from "./scenario.ts"
import { VerifyRun } from "./verify-run.ts"

const startupTimeout = Duration.minutes(3)

const stopTimeout = Duration.seconds(30)

const answersAt = /answers at (https:\/\/\S+)/

/** A failure in one step of the check, named by the step. */
const inStep =
  (step: string) =>
  <A, R>(effect: Effect.Effect<A, CheckFailedError | PlatformError, R>) =>
    Effect.mapError(
      effect,
      (error) =>
        new CheckFailedError({
          detail: `${step}: ${error._tag === "CheckFailedError" ? error.detail : error.message}`,
        }),
    )

/** What the stage owns in Docker: Alchemy labels each container and volume with its stack and stage. */
const stageResources = (app: GeneratedApp) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const filters = ["--filter", `label=alchemy::stack=${path.basename(app.directory)}`]
    const stageFilter = ["--filter", "label=alchemy::stage=local"]
    const ids = (args: ReadonlyArray<string>) =>
      runCommand(app.directory, "docker", [...args, ...filters, ...stageFilter]).pipe(
        Effect.tap((result) => exitedZero(`docker ${args[0]}`, result)),
        Effect.map((result) => result.output.split("\n").filter((line) => line !== "")),
      )
    return {
      containers: yield* ids(["ps", "--all", "--quiet", "--no-trunc"]),
      volumes: yield* ids(["volume", "ls", "--quiet"]),
    }
  })

/**
 * A branch of the run's own, so the app's host (`<branch>.<app>.localhost`) is one no other run or checkout routes:
 * the machine's proxy refuses a host that another route file claims. The branch needs a commit to have a name.
 */
const ownBranch = (app: GeneratedApp) =>
  Effect.gen(function* () {
    const run = yield* VerifyRun
    const path = yield* Path.Path
    const git = (...args: ReadonlyArray<string>) =>
      runCommand(app.directory, "git", args).pipe(
        Effect.flatMap((result) => exitedZero(`git ${args.join(" ")}`, result)),
      )
    yield* git("init", "--quiet", "--initial-branch", path.basename(run.directory))
    yield* git(
      "-c",
      "user.name=verify",
      "-c",
      "user.email=verify@localhost",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "verify",
    )
  })

/**
 * The proxy's CA, as the app's environment names it (`NODE_EXTRA_CA_CERTS`), as a client that trusts it for this
 * check's requests only.
 */
const trustingTheProxy = (app: GeneratedApp) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const result = yield* runCommand(app.directory, "pnpm", [
      "--silent",
      "dev",
      "run",
      "printenv",
      "NODE_EXTRA_CA_CERTS",
    ])
    yield* exitedZero("pnpm dev run printenv NODE_EXTRA_CA_CERTS", result)
    const ca = yield* fs.readFileString(String.trim(result.output))
    return NodeHttpClient.layerUndiciOptions({ connect: { ca } })
  })

/**
 * Starts `pnpm dev` until the scope closes and waits for its `answers at <url>` line. Stopping sends SIGINT to its
 * process group, as Ctrl-C in a terminal does.
 */
const startDev = (app: GeneratedApp) =>
  Effect.gen(function* () {
    const output = yield* Ref.make("")
    const answered = yield* Deferred.make<string>()
    const onOutput = (text: string) =>
      Ref.updateAndGet(output, (seen) => seen + text).pipe(
        Effect.flatMap((seen) => {
          const url = answersAt.exec(seen)?.[1]
          return url === undefined ? Effect.void : Deferred.succeed(answered, url)
        }),
      )
    const dev = yield* startCommand(app.directory, "pnpm", ["dev"], {}, onOutput)
    const stop = dev.kill({ killSignal: "SIGINT", forceKillAfter: stopTimeout }).pipe(
      Effect.andThen(dev.exitStatus),
      Effect.flatMap((status) =>
        status._tag === "Signaled" && status.signal === "SIGKILL"
          ? new CheckFailedError({ detail: `still running ${Duration.format(stopTimeout)} after SIGINT` })
          : Effect.void,
      ),
    )
    yield* Effect.addFinalizer(() => Effect.ignore(stop))
    const exited = dev.exitCode.pipe(
      Effect.flatMap((code) => new CheckFailedError({ detail: `pnpm dev exited ${code} before answering` })),
    )
    const url = yield* Effect.raceFirst(Deferred.await(answered), exited).pipe(
      Effect.timeoutOrElse({
        duration: startupTimeout,
        orElse: () =>
          new CheckFailedError({ detail: `no "answers at" line within ${Duration.format(startupTimeout)}` }),
      }),
    )
    return { url: (path: string) => `${url}${path}`, stop }
  })

export const devStackRoundTrip: Check = {
  name: "pnpm dev from nothing answers POST /notes and GET /notes, pnpm dev run pnpm test passes, pnpm dev down leaves no container or volume",
  run: (app) =>
    Effect.gen(function* () {
      const before = yield* stageResources(app)
      // Runs after `pnpm dev` stopped, so a failed step leaves nothing behind.
      yield* Effect.addFinalizer(() => Effect.ignore(runCommand(app.directory, "pnpm", ["dev", "down"])))
      yield* ownBranch(app)
      const dev = yield* startDev(app).pipe(inStep("pnpm dev"))
      const client = yield* trustingTheProxy(app).pipe(inStep("the proxy's CA"))
      yield* notesRoundTripAt(dev.url).pipe(Effect.provide(client), inStep("POST /notes, then GET /notes"))
      yield* runCommand(app.directory, "pnpm", ["dev", "run", "pnpm", "test"]).pipe(
        Effect.flatMap((result) => exitedZero("pnpm dev run pnpm test", result)),
      )
      const up = yield* stageResources(app)
      const created = {
        containers: up.containers.filter((id) => !before.containers.includes(id)),
        volumes: up.volumes.filter((id) => !before.volumes.includes(id)),
      }
      if (created.containers.length === 0 || created.volumes.length === 0) {
        return yield* new CheckFailedError({
          detail: `expected the stage's container and volume, found ${JSON.stringify(created)}`,
        })
      }
      yield* dev.stop.pipe(inStep("stopping pnpm dev"))
      yield* runCommand(app.directory, "pnpm", ["dev", "down"]).pipe(
        Effect.flatMap((result) => exitedZero("pnpm dev down", result)),
      )
      const after = yield* stageResources(app)
      const left = [
        ...after.containers.filter((id) => created.containers.includes(id)),
        ...after.volumes.filter((id) => created.volumes.includes(id)),
      ]
      if (left.length > 0) {
        return yield* new CheckFailedError({ detail: `pnpm dev down left ${left.join(", ")}` })
      }
    }).pipe(Effect.scoped),
}
