import { PgClient } from "@effect/sql-pg"
import * as PgDrizzle from "drizzle-orm/effect-postgres"
import { Config, Context, Layer } from "effect"

const PgClientLayer = PgClient.layerConfig({
  url: Config.Redacted("DATABASE_URL"),
  applicationName: Config.succeed("{{stack:projectName}}"),
})

export class Db extends Context.Service<Db>()("@repo/db/db", { make: PgDrizzle.makeWithDefaults() }) {
  static readonly layer = Layer.effect(this, this.make).pipe(Layer.provideMerge(PgClientLayer))
}
