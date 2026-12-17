import { PgClient } from "@effect/sql-pg"
import * as PgDrizzle from "drizzle-orm/effect-postgres"
import { Config, Context, Layer } from "effect"

/** The app's one connection pool. Drizzle, and later rowcast and Better Auth, share it (decisions 0001, 0009). */
const PgClientLayer = PgClient.layerConfig({
  url: Config.Redacted("DATABASE_URL"),
  applicationName: Config.succeed("{{stack:projectName}}"),
})

/** Drizzle on the app's `PgClient`. `Db.layer` also provides `PgClient` and `SqlClient`, so provide it once. */
export class Db extends Context.Service<Db>()("@repo/db/db", { make: PgDrizzle.makeWithDefaults() }) {
  static readonly layer = Layer.effect(this, this.make).pipe(Layer.provideMerge(PgClientLayer))
}
