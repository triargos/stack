import { Config, Effect, FileSystem, Record } from "effect"
import { Digest } from "effect/crypto"
import { Base64 } from "effect/encoding"
import { parseEnv } from "node:util"
import { databaseUrl } from "./database.ts"
import { baseUrl, rootCa } from "./proxy.ts"
import { repoRoot } from "./stage.ts"

const examplesFile = `${repoRoot}/apps/server/.env.example`

const developmentSecret = Effect.fn("developmentSecret")(function* (key: string) {
  const digest = yield* Digest.Digest
  const bytes = yield* digest.digest(Digest.sha256, new TextEncoder().encode(key))

  return Base64.encode(bytes)
})

/**
 * The app's settings in development: from the shell, or else from `.env.example`. One that is empty there is a secret,
 * so that Git holds none that someone could copy to production.
 */
export const environment = Effect.gen(function* () {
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

  return {
    ...settings,
    APP_ENVIRONMENT: "development",
    DATABASE_URL: yield* databaseUrl,
    BASE_URL: yield* baseUrl,
    // Node trusts the proxy's certificates: `pnpm dev run`, and the app calling itself.
    NODE_EXTRA_CA_CERTS: rootCa,
  }
})
