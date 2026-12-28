import { Config, Effect, FileSystem, Record, Schema } from "effect"
import { Digest, SecureRandom } from "effect/crypto"
import { Base64 } from "effect/encoding"
import * as os from "node:os"
import { parseEnv } from "node:util"
import { DevError, local, repoRoot } from "./stage.ts"

/** The machine's PostgreSQL (`services.yaml`): its password, and the lock that one `docker compose up` holds. */
export const servicesHome = `${os.homedir()}/.local/state/dev-postgres`

const Secrets = Schema.Struct({ POSTGRES_PASSWORD: Schema.String })

export type Secrets = typeof Secrets.Type

/** What a command needs to reach the app's database and the app, as `pnpm dev run` hands it on. */
const Environment = Schema.Struct({
  DATABASE_URL: Schema.String,
  BASE_URL: Schema.String,
  // Node trusts the proxy's certificates: `pnpm dev run`, and the app calling itself.
  NODE_EXTRA_CA_CERTS: Schema.String,
})

export type Environment = typeof Environment.Type

/** `values` in `file`, readable by this user only. Written whole, so a reader never sees half of it. */
const write = <S extends Schema.Codec<unknown, unknown>>(schema: S, file: string, values: S["Type"]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const json = yield* Schema.encodeEffect(Schema.fromJsonString(schema))(values)
    yield* fs.writeFileString(`${file}.tmp`, json, { mode: 0o600 })
    yield* fs.rename(`${file}.tmp`, file)
  })

const read = <S extends Schema.Codec<unknown, unknown>>(schema: S, file: string) =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(file)),
    Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(schema))),
  )

const secretsFile = `${servicesHome}/secrets.json`

/** The machine's PostgreSQL password, made on first use. A file that cannot be read fails: it is never replaced. */
export const secrets = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem

  if (yield* fs.exists(secretsFile)) {
    return yield* read(Secrets, secretsFile)
  }

  const random = yield* SecureRandom.SecureRandom
  const made = { POSTGRES_PASSWORD: yield* random.uuidV4() }
  yield* fs.makeDirectory(servicesHome, { recursive: true })
  yield* write(Secrets, secretsFile, made)

  return made
})

const environmentFile = `${local}/environment.json`

/** Kept for `pnpm dev run` and the other commands that need the app's environment. */
export const remember = (environment: Environment) => write(Environment, environmentFile, environment)

export const forget = Effect.flatMap(FileSystem.FileSystem, (fs) =>
  fs.remove(environmentFile, { force: true }),
)

export const remembered = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.exists(environmentFile))

const examplesFile = `${repoRoot}/apps/server/.env.example`

/** 32 bytes that only this machine knows, the same at every start. */
const developmentSecret = Effect.fn("developmentSecret")(function* (key: string) {
  const digest = yield* Digest.Digest
  const { POSTGRES_PASSWORD } = yield* secrets

  const bytes = yield* digest.digest(Digest.sha256, new TextEncoder().encode(`${POSTGRES_PASSWORD}:${key}`))

  return Base64.encode(bytes)
})

/**
 * `environment` and the app's other settings: each from where `pnpm dev` runs, or else the value for development that
 * `.env.example` gives it. One that is empty there is a secret, so that no secret is ever written down in Git.
 */
export const appEnvironment = Effect.fn("appEnvironment")(function* (environment: Environment) {
  const fs = yield* FileSystem.FileSystem
  const examples = (yield* fs.exists(examplesFile)) ? yield* fs.readFileString(examplesFile) : ""

  const defaults = yield* Effect.all(
    Record.map(parseEnv(examples), (value = "", key) =>
      value === "" ? developmentSecret(key) : Effect.succeed(value),
    ),
    { concurrency: 1 },
  )

  const settings = yield* Config.all(
    Record.map(defaults, (value, key) => Config.String(key).pipe(Config.withDefault(value))),
  )

  return { ...settings, ...environment }
})

/** The environment of the last `pnpm dev` in this checkout. */
export const current = Effect.gen(function* () {
  if (!(yield* remembered)) {
    return yield* DevError.make({ message: "Run `pnpm dev` first." })
  }

  return yield* read(Environment, environmentFile)
})
