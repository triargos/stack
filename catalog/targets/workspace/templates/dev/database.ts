import { Effect, Redacted } from "effect"
import { services } from "./compose.ts"
import type { Environment } from "./environment.ts"
import { name } from "./names.ts"
import { attached, capture, checked } from "./stage.ts"

/** The checkout's database on the machine's PostgreSQL, as the app reaches it. */
export const databaseUrl = (address: string, password: string) =>
  `postgresql://postgres:${encodeURIComponent(password)}@${address}/${name}`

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
export const migrate = (environment: Environment) =>
  checked("pnpm", ["--silent", "db:migrate"], {
    env: { DATABASE_URL: Redacted.make(environment.DATABASE_URL) },
  })

/** Creates the checkout's database when it is missing, then migrates it. */
export const prepareDatabase = Effect.fn("prepareDatabase")(function* (environment: Environment) {
  if (!(yield* exists)) {
    yield* create
  }

  yield* migrate(environment)
})

/** Replaces the checkout's database with an empty one and migrates it. */
export const reset = Effect.fn("reset")(function* (environment: Environment) {
  yield* drop
  yield* create
  yield* migrate(environment)
})

/** psql on the checkout's database. */
export const psql = (args: ReadonlyArray<string>) => attached("docker", [...psqlIn(name), ...args])
