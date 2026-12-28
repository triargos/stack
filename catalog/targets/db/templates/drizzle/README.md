# Migrations

`pnpm db:generate` writes one folder per migration here from the tables in `src/**/*-table.ts`.
`pnpm db:migrate` applies the ones the database has not seen, and lists them in `drizzle.migrations`.

`start` is empty: each block's first migration follows it, on a branch of its own. The next one you generate follows them all.

A `migration.ts` beside a `migration.sql` runs right after it, in the same transaction: both apply or neither does.

```ts
const migration: Migration = Effect.gen(function* () {
  const db = yield* Db
  yield* db.execute(sql`update note set text = trim(text)`)
})

export default migration
```

For a migration with only code, run `pnpm --filter @repo/db exec drizzle-kit generate --custom --name <name>`. Do not use `drizzle-kit migrate`: it skips the code.
