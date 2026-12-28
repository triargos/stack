import { sql } from "drizzle-orm"
import { type MigrationMeta, readMigrationFiles } from "drizzle-orm/migrator"
import { Effect, FileSystem, Path, Schema } from "effect"
import type { DatabaseError } from "./database-error.ts"
import { Db, type Transaction } from "./db.ts"

/** The default export of a `migration.ts`. It runs right after the `migration.sql` beside it. */
export type Migration = Effect.Effect<void, DatabaseError, Db | Transaction>

class MigrationImportError extends Schema.TaggedError<
  MigrationImportError,
  { readonly brand: unique symbol }
>()("MigrationImportError", { file: Schema.String, cause: Schema.Defect() }) {}

const MigrationModule = Schema.Struct({
  default: Schema.declare((value): value is Migration => Effect.isEffect(value)),
})

// oxlint-disable-next-line effect/noDynamicImports -- a migration is found by its folder, not known ahead
const importModule = (url: URL): Promise<typeof MigrationModule.Encoded> => import(url.href)

const importMigration = Effect.fn("importMigration")(function* (file: string) {
  const path = yield* Path.Path
  const url = yield* path.toFileUrl(path.resolve(file))

  const module = yield* Effect.tryPromise({
    try: () => importModule(url),
    catch: (cause) => MigrationImportError.make({ file, cause }),
  })

  return yield* Schema.decodeEffect(MigrationModule)(module)
})

const runCode = Effect.fn("runCode")(function* (folder: string, name: string) {
  const fs = yield* FileSystem.FileSystem
  const file = `${folder}/${name}/migration.ts`

  if (yield* fs.exists(file)) {
    const { default: migration } = yield* importMigration(file)
    yield* migration
  }
})

const isApplied = Effect.fn("isApplied")(function* (name: string) {
  const db = yield* Db
  const count = yield* db.$count(sql`drizzle.migrations`, sql`name = ${name}`)

  return count > 0
})

const applyMigration = Effect.fn("applyMigration")(function* (folder: string, migration: MigrationMeta) {
  const db = yield* Db

  yield* Effect.forEach(migration.sql, (statement) => db.execute(sql.raw(statement)), {
    concurrency: 1,
    discard: true,
  })
  yield* runCode(folder, migration.name)
  yield* db.execute(sql`insert into drizzle.migrations (name) values (${migration.name})`)
})

const exclusively = Effect.fn("exclusively")(function* <A, E, R>(effect: Effect.Effect<A, E, R>) {
  const db = yield* Db
  const lock = db.execute(sql`select pg_advisory_xact_lock(hashtext('migrations'))`)

  return yield* lock.pipe(Effect.andThen(effect), db.transaction)
})

const createJournal = Effect.gen(function* () {
  const db = yield* Db

  yield* db.execute(sql`create schema if not exists drizzle`)
  yield* db.execute(sql`
    create table if not exists drizzle.migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    )
  `)
})

/** Applies every pending migration in `folder`: its SQL, its code and its journal row commit together or not at all. */
export const migrateDatabase = Effect.fn("migrateDatabase")(function* (folder: string) {
  yield* exclusively(createJournal)
  const migrations = yield* Effect.sync(() => readMigrationFiles({ migrationsFolder: folder }))

  yield* Effect.forEach(
    migrations,
    (migration) =>
      exclusively(
        isApplied(migration.name).pipe(
          Effect.flatMap((applied) => (applied ? Effect.void : applyMigration(folder, migration))),
        ),
      ),
    { concurrency: 1, discard: true },
  )
})
