import { Effect, Redacted } from "effect"
import { services } from "./compose.ts"
import { name } from "./names.ts"
import { attached, capture, checked, DevError } from "./stage.ts"

/** The checkout's database on the machine's PostgreSQL, at the loopback port Docker gave it. */
export const databaseUrl = Effect.gen(function* () {
  const address = yield* capture("docker", [...services, "port", "postgres", "5432"])

  if (!/^127\.0\.0\.1:\d+$/.test(address)) {
    return yield* DevError.make({
      message: `PostgreSQL has no loopback port (\`docker compose port\`: ${address})`,
    })
  }

  return `postgresql://postgres:postgres@${address}/${name}`
})

// psql inside the PostgreSQL container, as its superuser: no client on the host, no password. Compose gives it a
// terminal when this process's output is one.
const psqlIn = (database: string) => [
  ...services,
  "exec",
  "postgres",
  "psql",
  "--username",
  "postgres",
  "--dbname",
  database,
]

// `name` is a DNS label (`names.ts`): quoted, it is a valid identifier and literal as it is.
const onServer = (statement: string) =>
  capture("docker", [
    ...psqlIn("postgres"),
    "--no-align",
    "--tuples-only",
    "--set",
    "ON_ERROR_STOP=1",
    "--command",
    statement,
  ])

const exists = onServer(`SELECT 1 FROM pg_database WHERE datname = '${name}'`).pipe(
  Effect.map((rows) => rows === "1"),
)

const create = onServer(`CREATE DATABASE "${name}"`)

/** Drops the checkout's database, ending the connections it has. */
export const drop = onServer(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)

/** Applies the pending migrations: the db package skips the ones its journal lists. */
export const migrate = Effect.flatMap(databaseUrl, (url) =>
  checked("pnpm", ["--silent", "db:migrate"], { env: { DATABASE_URL: Redacted.make(url) } }),
)

/** Creates and migrates the checkout's database when it is missing. */
export const prepareDatabase = Effect.gen(function* () {
  if (!(yield* exists)) {
    yield* create
    yield* migrate
  }
})

/** Replaces the checkout's database with an empty one and migrates it. */
export const reset = Effect.andThen(drop, prepareDatabase)

/** psql on the checkout's database. */
export const psql = (args: ReadonlyArray<string>) => attached("docker", [...psqlIn(name), ...args])
