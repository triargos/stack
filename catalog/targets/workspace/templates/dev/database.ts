import { Effect, Redacted } from "effect"
import { postgres, startPostgres } from "./compose.ts"
import { attached, capture, checked, DevError, exclusive, local } from "./stage.ts"

export const databaseUrl = Effect.gen(function* () {
  const address = yield* capture("docker", [...postgres, "port", "postgres", "5432"])

  if (!/^127\.0\.0\.1:\d+$/.test(address)) {
    return yield* DevError.make({
      message: `PostgreSQL has no loopback port (\`docker compose port\`: ${address})`,
    })
  }

  return `postgresql://postgres:postgres@${address}/postgres`
})

const applyMigrations = Effect.flatMap(databaseUrl, (url) =>
  checked("pnpm", ["--silent", "db:migrate"], { env: { DATABASE_URL: Redacted.make(url) } }),
)

// `pnpm dev` and every `pnpm dev run` migrate, one at a time: a migration pulled since the last one applies first.
export const migrate = exclusive(`${local}/migrate.pid`).pipe(
  Effect.andThen(startPostgres),
  Effect.andThen(applyMigrations),
  Effect.scoped,
)

const psqlIn = (database: string) => [
  ...postgres,
  "exec",
  "postgres",
  "psql",
  "--username",
  "postgres",
  "--dbname",
  database,
]

// In the container a running `pnpm dev` connects to: a new one would answer on another port.
const recreate = checked("docker", [
  ...psqlIn("template1"),
  "--set",
  "ON_ERROR_STOP=1",
  "--command",
  "DROP DATABASE postgres WITH (FORCE)",
  "--command",
  "CREATE DATABASE postgres",
])

export const reset = startPostgres.pipe(Effect.andThen(recreate), Effect.andThen(migrate))

export const psql = (args: ReadonlyArray<string>) =>
  Effect.andThen(startPostgres, attached("docker", [...psqlIn("postgres"), ...args]))
