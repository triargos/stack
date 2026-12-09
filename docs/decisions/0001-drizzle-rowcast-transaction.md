# 0001 drizzle-rowcast-transaction
Status: passed (Drizzle writes and rowcast `publish` commit and roll back together, with both transaction APIs)

## Claim
A Drizzle write (`drizzle-orm/effect-postgres` on `@effect/sql-pg`'s `PgClient`) and a rowcast `publish` (`PgSyncStorage` on `SqlClient`) share one database transaction.

## Result
Spike: `spikes/drizzle-rowcast-transaction`. Rerun: `pnpm install && pnpm verify` (Compose project `drizzle-rowcast-transaction`, Postgres on 54321, then `tsc` and vitest). 14/14 tests pass, `tsc` is clean.
- `test/transaction.test.ts`: Drizzle insert + `AppSync.publish(Notes.changed(...))`.
  - `sql.withTransaction`, `db.transaction((tx) => ...)`, and `db.transaction` that ignores `tx` and uses the outer `db`: all work.
  - Commit: row 1, `sync_row_versions` 1, `sync_pending_changes` 0. rowcast numbered the change in `afterCommit` before the transaction returned.
  - Rollback: a failure after both writes leaves 0 rows and 0 change records.
  - Inside the transaction, `txid_current()` is the same through Drizzle and through `SqlClient`. Outside a transaction the two differ (control test).
  - A rowcast storage failure (table renamed away) fails with `SyncStorageError` and rolls back the Drizzle insert.
- `test/rowcast-dates.test.ts`: a view read through Drizzle, with the row `Note { updatedAt: Schema.DateTimeUtc }`.
  - First load: frame `resets: true`, `cursor: 1`, `updatedAt: "2026-03-01T10:00:00.123Z"`, which decodes back to the same instant.
  - Reopened with that cursor: only the next row (`resets: false`, `cursor: 2`).
  - Passes with the default `PgClient` and with a client that decodes `timestamptz` to raw ISO strings.
- `test/docs-config.test.ts`: Drizzle's documented `types: { getTypeParser }` config fails every query with `Invalid PgTypes Registry`.
- `test/migrations.test.ts`:
  - `drizzle-kit generate` says "No schema changes" for the committed migration.
  - On an emptied database, `node src/migrate-main.ts` run twice creates `public.notes`, `drizzle.__drizzle_migrations` (1 row), `public.sync_*` and `sync_migrations` (1 row).
- `test/type-notes.ts` (checked by `tsc`): the type errors listed under Findings.

## Exact versions
Node 26.12.1, pnpm 12.9.1, effect / @effect/sql-pg / @effect/platform-node / @effect/vitest 4.2.1, @rowcast/core 0.0.1-beta.0, drizzle-orm 1.0.0-rc.6, drizzle-kit 1.0.0-rc.6, typescript 7.0.2, vitest 5.1.2, @types/node 26.6.11. Postgres 18.6 (`postgres:18-alpine@sha256:9ba53c7d…085b`).

## Findings
- Both transaction APIs work. Drizzle's `transaction` calls `PgClient.withTransaction`. Effect SQL keeps the open transaction in the fiber's context, keyed per client instance. So repositories can take the `Db` service, not a `tx` handle, and the use case opens the transaction (`sql.withTransaction` or `db.transaction`).
- Condition: Drizzle and rowcast must use the same client instance. One `PgClient.layer` provides both `PgClient` and `SqlClient`. Build `Db` from that layer, and never from a second `PgClient` layer.
- Dates: do not copy Drizzle's `connect-effect-postgres` docs.
  - Their `types.getTypeParser` (from `pg`) is for the old sql-pg. `@effect/sql-pg` 4.2.1 has its own binary protocol, and `types` is a `PgTypes.Registry`. The documented config does not compile, and at runtime it fails every query.
  - drizzle-orm rc.6's `effectPgCodecs` expect the driver's own decoding (`timestamptz` as `Date`). The template uses the default `PgClient` with no `types`.
  - If `timestamptz` is decoded to strings anyway, Drizzle `mode: "date"` returns a string typed as `Date`, a silent type lie.
  - `timestamptz` with `mode: "string"` is unsupported on effect-postgres (the driver's doc comment). Use `mode: "date"`.
- rowcast does not care about date parsing. Its own reads use `::text`. Rows are encoded through the view's Schema, so the view maps Drizzle records to the row class (`DateTime.makeUnsafe(record.updatedAt)` → `DateTimeUtc`).
- Migrations: the two histories are separate and do not conflict.
  - Drizzle: drizzle-kit rc.6 writes `drizzle/<timestamp>_<name>/{migration.sql,snapshot.json}`. Apply it with `migrate(db, { migrationsFolder })` from `drizzle-orm/effect-postgres/migrator`. History goes to `drizzle.__drizzle_migrations`.
  - rowcast: `PgSyncStorage.layerMigrations()` creates `public.sync_*`, history in `sync_migrations`.
  - Wiring: the deploy entrypoint merges both layers. The server uses `PgSyncStorage.layerStorage()`.
  - Keep app tables off the `sync_` prefix. drizzle-kit does not see the `sync_*` tables, because it diffs against snapshots, not the live database.
- Type notes:
  - drizzle-orm#6685 is fixed in rc.6. `$client` is `Context.Service.Shape<typeof PgClient>`, and `Context.make(PgClient, db.$client)` compiles.
  - `RowSelection.$match` with a Drizzle query builder in each branch types the yielded rows as `unknown`. Branch on `selection._tag` instead.
  - `db.execute` returns `{ rows }`, not an array.
  - Drizzle's docs use `Context.Tag` (Effect 3). Effect 4 uses `Context.Service`.

## Not verified
- Two separate `PgClient` layers for Drizzle and rowcast. I expect no shared transaction, based on the source; not run.
- Nesting the two APIs (savepoints), `db.transaction` isolation config, and Drizzle relational queries (`db.query`) inside the transaction.
- Concurrent writers, `PgSyncWake`, `SyncMaintenance`, the RPC/HTTP transport.
- The `drizzle-kit migrate` CLI (only the programmatic `migrate` was run).
