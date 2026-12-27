import { assert, layer } from "@effect/vitest"
import { eq, sql } from "drizzle-orm"
import { Array, Effect, Layer, Ref } from "effect"
import { SecureRandom } from "effect/crypto"
import { SqlClient } from "effect/sql"
import { authorTable } from "../src/author-table.ts"
import { catchConstraints } from "../src/database-error.ts"
import { Db } from "../src/db.ts"
import { postTable } from "../src/post-table.ts"

const freshEmail = SecureRandom.SecureRandom.use((random) => random.uuidV7()).pipe(
  Effect.map((uuid) => `${uuid}@example.com`),
)

const insertAuthor = Effect.fn("insertAuthor")(function* (email: string) {
  const db = yield* Db
  const [author] = yield* db.insert(authorTable).values({ email }).returning()

  return yield* Effect.fromNullishOr(author)
})

const createAuthor = Effect.fn("createAuthor")(
  function* (email: string) {
    return yield* insertAuthor(email)
  },
  (effect) => Db.use((db) => db.transaction(effect)),
  catchConstraints({ author_email_key: () => Effect.fail("taken" as const) }),
)

const countAuthors = Effect.fn("countAuthors")(function* (email: string) {
  const db = yield* Db

  return yield* db.$count(authorTable, eq(authorTable.email, email))
})

const TestLayer = Layer.mergeAll(Db.layer, SecureRandom.layerWebCrypto)

layer(TestLayer)("Db", (it) => {
  it.effect("fails with a tagged error that names the constraint", () =>
    Effect.gen(function* () {
      const db = yield* Db
      const email = yield* freshEmail
      const author = yield* insertAuthor(email)

      const taken = yield* insertAuthor(email).pipe(
        Effect.catchTag("UniqueViolation", ({ constraint }) => Effect.succeed(constraint)),
      )

      const invalid = yield* insertAuthor("nobody").pipe(
        Effect.catchTag("CheckViolation", ({ constraint }) => Effect.succeed(constraint)),
      )

      const orphan = yield* db
        .insert(postTable)
        .values({ slug: email, authorId: -1 })
        .pipe(Effect.catchTag("ForeignKeyViolation", ({ constraint }) => Effect.succeed(constraint)))

      const missing = yield* db
        .execute(sql`insert into author (email) values (null)`)
        .pipe(Effect.catchTag("NotNullViolation", ({ column }) => Effect.succeed(column)))

      yield* db.insert(postTable).values({ slug: email, authorId: author.id })

      const referenced = yield* db
        .delete(authorTable)
        .where(eq(authorTable.id, author.id))
        .pipe(catchConstraints({ post_author_fkey: () => Effect.succeed("has posts") }))

      const syntax = yield* db.execute(sql`selec 1`).pipe(
        Effect.as("ran"),
        Effect.catchTag("SqlSyntaxError", () => Effect.succeed("syntax")),
      )

      assert.deepStrictEqual(
        [taken, invalid, orphan, missing, referenced, syntax],
        ["author_email_key", "author_email_at", "post_author_fkey", "email", "has posts", "syntax"],
      )
    }),
  )

  it.effect("dies on a constraint that catchConstraints does not name", () =>
    Effect.gen(function* () {
      const exit = yield* insertAuthor("nobody").pipe(
        catchConstraints({ author_email_key: () => Effect.void }),
        Effect.catchDefect(() => Effect.succeed("died")),
      )

      assert.strictEqual(exit, "died")
    }),
  )

  it.effect("keeps a transaction usable after a violation caught in a nested one", () =>
    Effect.gen(function* () {
      const db = yield* Db

      const [first, second, third] = yield* Effect.all([freshEmail, freshEmail, freshEmail], {
        concurrency: 1,
      })

      yield* createAuthor(first)

      yield* createAuthor(first).pipe(
        Effect.catch(() => createAuthor(second)),
        Effect.andThen(createAuthor(third)),
        db.transaction,
      )

      const counts = yield* Effect.forEach([first, second, third], countAuthors, { concurrency: 1 })
      assert.deepStrictEqual(counts, [1, 1, 1])
    }),
  )

  it.effect("rolls back a failed transaction, and runs afterCommit only for one that commits", () =>
    Effect.gen(function* () {
      const db = yield* Db
      const [lost, kept] = yield* Effect.all([freshEmail, freshEmail], { concurrency: 1 })
      const committed = yield* Ref.make<ReadonlyArray<string>>([])

      const create = Effect.fn("create")(function* (email: string) {
        yield* createAuthor(email)
        yield* db.afterCommit(Ref.update(committed, Array.append(email)))
      })

      const failure = yield* create(lost).pipe(
        Effect.andThen(Effect.fail("refused" as const)),
        db.transaction,
        Effect.flip,
      )

      yield* create(kept).pipe(db.transaction)

      const counts = yield* Effect.forEach([lost, kept], countAuthors, { concurrency: 1 })
      const afterCommits = yield* Ref.get(committed)
      assert.strictEqual(failure, "refused")
      assert.deepStrictEqual(counts, [0, 1])
      assert.deepStrictEqual(afterCommits, [kept])
    }),
  )

  it.effect("takes an isolation level from Effect's BeginTransaction", () =>
    Effect.gen(function* () {
      const db = yield* Db

      const rows = yield* db
        .execute<{ level: string }>(sql`select current_setting('transaction_isolation') as level`, "objects")
        .pipe(
          db.transaction,
          Effect.provideService(SqlClient.BeginTransaction, "BEGIN ISOLATION LEVEL SERIALIZABLE"),
        )

      assert.deepStrictEqual(rows, [{ level: "serializable" }])
    }),
  )

  it.effect("ran the code of a migration.ts, and reads relations", () =>
    Effect.gen(function* () {
      const db = yield* Db

      const author = yield* db.query.author.findFirst({
        where: { email: "first@example.com" },
        with: { posts: true },
      })

      assert.deepStrictEqual(author?.posts, [])
    }),
  )
})
