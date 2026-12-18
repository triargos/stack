import { migrate } from "drizzle-orm/effect-postgres/migrator"
import { Effect } from "effect"
import { Db } from "./db.ts"

export const migrateDatabase = Effect.gen(function* () {
  const db = yield* Db
  yield* migrate(db, { migrationsFolder: "drizzle" })
}).pipe(Effect.withSpan("migrateDatabase"))
