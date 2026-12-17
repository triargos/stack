import { Context, Duration, Effect, Layer, Option, Path, Schedule } from "effect"
import { ChildProcessSpawner } from "effect/process"
import { createServer } from "node:net"
import { runCommand } from "./command.ts"
import { CheckFailedError, exitedZero } from "./scenario.ts"
import { VerifyRun } from "./verify-run.ts"

/** Postgres 18.6, the image decision 0001 ran on. */
const image = "postgres:18-alpine@sha256:9ba53c7d41ea093baf5c1ba635ba5434c4f979880527d49bb7d9237d3193085b"

/** The ports this repo may bind for Postgres. */
const allowedPorts = [54340, 54341, 54342, 54343, 54344, 54345, 54346, 54347, 54348, 54349]

const password = "verify"

const startupTimeout = Duration.seconds(60)

const isFree = (port: number) =>
  Effect.callback<boolean>((resume) => {
    const server = createServer()
    server.once("error", () => resume(Effect.succeed(false)))
    server.listen(port, "127.0.0.1", () => server.close(() => resume(Effect.succeed(true))))
  })

const freePort = Effect.findFirst(allowedPorts, isFree).pipe(
  Effect.flatMap(
    Option.match({
      onNone: () => new CheckFailedError({ detail: `no free port in ${allowedPorts.join(", ")}` }),
      onSome: Effect.succeed,
    }),
  ),
)

const docker = (label: string, args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const run = yield* VerifyRun
    const result = yield* runCommand(run.directory, "docker", args)
    yield* exitedZero(label, result)
  })

/** Runs the container until the scope closes; `--rm` removes it once stopped. */
const startContainer = (container: string, port: number) =>
  Effect.acquireRelease(
    docker("docker run", [
      "run",
      "--detach",
      "--rm",
      "--name",
      container,
      "--publish",
      `127.0.0.1:${port}:5432`,
      "--env",
      `POSTGRES_PASSWORD=${password}`,
      image,
    ]),
    () => docker("docker rm", ["rm", "--force", container]).pipe(Effect.ignore),
  )

// During init the image's server listens on its socket only, so a TCP answer means the real server is up.
const awaitReady = (container: string) =>
  docker("pg_isready", [
    "exec",
    container,
    "pg_isready",
    "--host",
    "127.0.0.1",
    "--username",
    "postgres",
  ]).pipe(
    Effect.retry({ schedule: Schedule.spaced("250 millis") }),
    Effect.timeoutOrElse({
      duration: startupTimeout,
      orElse: () =>
        new CheckFailedError({ detail: `Postgres not ready within ${Duration.format(startupTimeout)}` }),
    }),
  )

/** One Postgres container for the whole verify run; each generated app gets its own database in it. */
export class Postgres extends Context.Service<
  Postgres,
  {
    /** Creates the database and returns its URL */
    readonly createDatabase: (database: string) => Effect.Effect<string, CheckFailedError>
  }
>()("verify/Postgres") {
  static readonly layer = Layer.effect(
    Postgres,
    Effect.gen(function* () {
      const run = yield* VerifyRun
      const path = yield* Path.Path
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const port = yield* freePort
      const container = `${path.basename(run.directory)}-postgres`
      yield* startContainer(container, port)
      yield* awaitReady(container)
      yield* run.log(`\nPostgres ${image} in container ${container} on 127.0.0.1:${port}\n`)

      return Postgres.of({
        createDatabase: (database) =>
          docker("createdb", ["exec", container, "createdb", "--username", "postgres", database]).pipe(
            Effect.as(`postgres://postgres:${password}@127.0.0.1:${port}/${database}`),
            Effect.catchTag("PlatformError", (error) => new CheckFailedError({ detail: error.message })),
            Effect.provideService(VerifyRun, run),
            Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
          ),
      })
    }),
  )
}
