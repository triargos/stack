import { Effect } from "effect"
import { authorTable } from "../../src/author-table.ts"
import { Db, requireTransaction } from "../../src/db.ts"
import type { Migration } from "../../src/migrations.ts"

const migration: Migration = Effect.gen(function* () {
  const db = yield* Db
  yield* db.insert(authorTable).values({ email: "first@example.com" })
}).pipe(requireTransaction)

export default migration
