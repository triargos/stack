import { migrate } from "drizzle-orm/effect-postgres/migrator"
import { Effect } from "effect"
import { Db } from "./db.ts"

/** Applies every migration in `packages/db/drizzle` the database has not seen. Runs from `packages/db`, as drizzle-kit does. */
export const migrateDatabase = Effect.gen(function* () {
  const db = yield* Db
  yield* migrate(db, { migrationsFolder: "drizzle" })
}).pipe(Effect.withSpan("migrateDatabase"))
