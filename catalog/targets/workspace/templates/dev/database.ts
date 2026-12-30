import { Effect, Redacted } from "effect"
import { services } from "./compose.ts"
import { name } from "./names.ts"
import { attached, capture, checked, DevError } from "./stage.ts"

export const databaseUrl = Effect.gen(function* () {
  const address = yield* capture("docker", [...services, "port", "postgres", "5432"])

  if (!/^127\.0\.0\.1:\d+$/.test(address)) {
    return yield* DevError.make({
      message: `PostgreSQL has no loopback port (\`docker compose port\`: ${address})`,
    })
  }

  return `postgresql://postgres:postgres@${address}/${name}`
})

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

export const drop = onServer(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)

export const migrate = Effect.flatMap(databaseUrl, (url) =>
  checked("pnpm", ["--silent", "db:migrate"], { env: { DATABASE_URL: Redacted.make(url) } }),
)

export const prepareDatabase = Effect.gen(function* () {
  if (!(yield* exists)) {
    yield* create
    yield* migrate
  }
})

export const reset = Effect.andThen(drop, prepareDatabase)

export const psql = (args: ReadonlyArray<string>) => attached("docker", [...psqlIn(name), ...args])
