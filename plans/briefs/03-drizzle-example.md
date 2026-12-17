# Step 3: Drizzle in the base, and the `example` block (branch `step-3-drizzle-example`, result `plans/results/03-drizzle-example.md`)

Read first: `plans/template.md`, `plans/results/01-catalog-repo.md`, `plans/results/02-tooling.md`, `docs/decisions/0001-drizzle-rowcast-transaction.md` with its spike `spikes/drizzle-rowcast-transaction`, `docs/decisions/0008-catalog.md`, and the whole `effect-ddd` skill (`~/.agents/skills/effect-ddd/`). The skill's pages show Prisma; the layering is the same, the repository is Drizzle.

## Goal
The base app has a database. The first block, `example`, puts one aggregate through every layer, so the catalog proves a real slice and an agent has one to copy.

## Build
1. Base, Postgres with Drizzle: `drizzle-orm@1.0.0-rc.6` and `drizzle-kit@1.0.0-rc.6` on `@effect/sql-pg@4.2.1`.
   - One `PgClient` layer, built once and shared (0001, 0009), with `applicationName`. `DATABASE_URL` read through Effect `Config` as a redacted value.
   - `packages/db`: the Drizzle `Db` service, the schema entry, a migrations folder, and a migrate entrypoint (`pnpm db:migrate`). Do not use Drizzle's documented `PgClient` type-parser config (0001: it fails).
   - The server gets the database layer; `GET /health` stays as it is.
2. `CurrentUser = { userId, email, name }` as a service in the base, where the layering says it belongs, with one development adapter that provides a fixed user. Step 5 replaces the adapter with identity blocks; shape it so that swap touches the server's wiring only.
3. The `example` block, in `catalog/blocks/example/`, as small as it can be:
   - domain: `Note { id, text, createdBy, createdAt }` with a branded id; one rule, text is not empty.
   - application: the `createNote` use case, a `NoteRepository` port, a list query.
   - db: the `note` table, the Drizzle repository, the migration.
   - contract and server: `POST /notes` and `GET /notes`.
   - No events, no states.
   The block contributes files to the layer packages and edits the server's wiring through Stack Effect's structured edits (0008, step 6 of that spike). `create --target server/:example` and a later `add` of it must both work.
4. Tests in the generated app: the rule and the use case without a database (an in-memory repository behind the port); the Drizzle repository against a real Postgres from `DATABASE_URL`. No rule relaxed for tests, no disable comments; everything passes `pnpm check` as step 2 set it up (no warnings, no `Effect.run*`, no `process.env`, no `fetch`).
5. Verify: a scenario for the base with a database, one for `create` with `example`, one for `add example` to an existing base app. The verify run starts one Postgres 18 container for itself and removes it at the end. The example scenarios migrate, start the server, create a note over HTTP and list it. Do not add more rejection checks.
6. Remove the `unicorn/require-module-specifiers` exemption if no package is left as `export {}`; otherwise say which still are.
7. README: the `example` block and the database commands.

## Not in this step
Alchemy and `pnpm dev` (step 4), identity blocks, the web UI, rowcast. A Compose file in the generated app.

## Stop rule
If a block cannot add its routes and layers to the server through structured edits, stop and report what the catalog can and cannot do; do not replace the server's files wholesale.
