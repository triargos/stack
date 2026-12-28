# 0011 typed-database-errors
Status: adopted

## What changed
- `Db` is still Drizzle on the shared `PgClient` (0001). Its queries now fail with tagged errors that carry the constraint's name in the type, in place of Drizzle's single `EffectDrizzleQueryError`:
  - an insert names the constraints of its table;
  - a delete names the foreign keys that can stop it, following `on delete cascade`;
  - an update names both; a plain read names none.
- `catchConstraints({ user_email_key: () => EmailTakenError.make(...) })` handles the named constraints and dies on every other database error. A name the query cannot violate does not compile.
- `effect.pipe(db.transaction)` replaces `db.transaction((tx) => ...)`. `requireTransaction` puts `Transaction` in `R`, and only `db.transaction` provides it. `db.afterCommit` is Effect's own.
- `packages/db/src/table.ts` holds `pgTable`, `unique`, `uniqueIndex`, `index`, `primaryKey`, `check` and `foreignKey`: Drizzle's functions, with the name kept in the type. `packages/db/src/schema.ts` lists every table.
- A `migration.ts` beside a `migration.sql` runs in the same transaction. The app applies migrations itself and records them in `drizzle.migrations`.

## Why
- The names are in the schema already, but Drizzle's types drop them. Keeping them there means no second list of names to maintain by hand.
- The open transaction lives in the fiber, so a `tx` argument adds nothing and can be ignored by mistake (0001).
- Drizzle's migrator runs SQL only.

## How it is checked
- The example block's `packages/db/test/typed-database.test.ts` (behaviour against PostgreSQL) and `typed-errors.ts` (types, checked by `pnpm typecheck`), on two tables of their own. `test/migrations` makes the tables, one with a code migration, in a transaction that rolls back, so the app's schema and database stay as they are. `pnpm verify` runs them.
- The example block's `packages/db/test/schema.test.ts` compares the tables in `schema.ts` with the migrated database: constraint names, and the actions of foreign keys.

## What it costs
- Every constraint needs a name, below the columns. An inline `.unique()` or `.references()` throws when the table is built. A table made with Drizzle's own `pgTable` cannot be written to through `Db`.
- Foreign key actions are options, not methods. Of two tables that reference each other, one side needs its column's type written out.
- Type checking is slower: in the prototype, 100 tables went from 2.2 s to 4.0 s and 300 from 5.4 s to 11.0 s.
- `Db` replaces `prepareQuery` on Drizzle's session, which is internal. Check it when upgrading Drizzle.
- `drizzle-kit migrate` skips code and uses another journal. An app generated before this change that copies the new migrator must first list its applied migrations in `drizzle.migrations`, or they run again.

## Not covered
These still die as untyped or unnamed violations:
- constraints that exist only in SQL, and errors raised by triggers;
- an upsert that changes an id another table references;
- `on delete set null` that breaks a check of the other table.

Tables in a `pgSchema` are not supported.
