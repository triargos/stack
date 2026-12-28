import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { eq, sql } from "drizzle-orm"
import { Effect, Layer, Schema } from "effect"
import { catchConstraints } from "../src/database-error.ts"
import { Db, DbLayer } from "../src/db.ts"
import { migrateDatabase } from "../src/migrations.ts"
import { authorTable, postTable } from "./tables.ts"

class RolledBack extends Schema.TaggedError<RolledBack, { readonly brand: unique symbol }>()(
  "RolledBack",
  {},
) {}

const migrateTestTables = migrateDatabase("test/migrations")

/** Runs `test` with the tables of `test/migrations`, in a transaction that rolls back: the database keeps nothing. */
const withTestTables = Effect.fn("withTestTables")(function* <A, E, R>(test: Effect.Effect<A, E, R>) {
  const db = yield* Db

  yield* migrateTestTables.pipe(
    Effect.andThen(test),
    Effect.andThen(RolledBack.make()),
    db.transaction,
    Effect.catchTag("RolledBack", () => Effect.void),
  )
})

const insertAuthor = Effect.fn("insertAuthor")(function* (email: string) {
  const db = yield* Db

  yield* db.insert(authorTable).values({ email })
})

// In a savepoint of its own: PostgreSQL refuses every query after a failed one in the same transaction.
const createAuthor = Effect.fn("createAuthor")(function* (email: string) {
  const db = yield* Db

  yield* insertAuthor(email).pipe(db.transaction)
})

const countAuthors = Effect.fn("countAuthors")(function* (email: string) {
  const db = yield* Db

  return yield* db.$count(authorTable, eq(authorTable.email, email))
})

layer(Layer.mergeAll(DbLayer, NodeServices.layer))("Db", (it) => {
  it.effect("fails with a tagged error that names the constraint", () =>
    Effect.gen(function* () {
      const db = yield* Db

      const taken = yield* createAuthor("first@example.com").pipe(
        Effect.catchTag("UniqueViolation", ({ constraint }) => Effect.succeed(constraint)),
      )

      const invalid = yield* createAuthor("nobody").pipe(
        Effect.catchTag("CheckViolation", ({ constraint }) => Effect.succeed(constraint)),
      )

      const orphan = yield* db
        .insert(postTable)
        .values({ slug: "orphan", authorId: -1 })
        .pipe(
          db.transaction,
          Effect.catchTag("ForeignKeyViolation", ({ constraint }) => Effect.succeed(constraint)),
        )

      const missing = yield* db.execute(sql`insert into author (email) values (null)`).pipe(
        db.transaction,
        Effect.catchTag("NotNullViolation", ({ column }) => Effect.succeed(column)),
      )

      const syntax = yield* db.execute(sql`selec 1`).pipe(
        Effect.as("ran"),
        db.transaction,
        Effect.catchTag("SqlSyntaxError", () => Effect.succeed("syntax")),
      )

      assert.deepStrictEqual(
        [taken, invalid, orphan, missing, syntax],
        ["author_email_key", "author_email_at", "post_author_fkey", "email", "syntax"],
      )
    }).pipe(withTestTables),
  )

  it.effect("dies on a constraint that catchConstraints does not name", () =>
    Effect.gen(function* () {
      const exit = yield* createAuthor("nobody").pipe(
        catchConstraints({ author_email_key: () => Effect.void }),
        Effect.catchDefect(() => Effect.succeed("died")),
      )

      assert.strictEqual(exit, "died")
    }).pipe(withTestTables),
  )

  it.effect("keeps a transaction usable after a violation caught in a nested one", () =>
    Effect.gen(function* () {
      yield* createAuthor("first@example.com").pipe(
        catchConstraints({ author_email_key: () => createAuthor("second@example.com") }),
      )
      yield* createAuthor("third@example.com")

      const counts = yield* Effect.forEach(
        ["first@example.com", "second@example.com", "third@example.com"],
        countAuthors,
        { concurrency: 1 },
      )

      assert.deepStrictEqual(counts, [1, 1, 1])
    }).pipe(withTestTables),
  )

  it.effect("runs the code of a migration.ts once", () =>
    Effect.gen(function* () {
      yield* migrateTestTables

      const count = yield* countAuthors("first@example.com")
      assert.strictEqual(count, 1)
    }).pipe(withTestTables),
  )
})
