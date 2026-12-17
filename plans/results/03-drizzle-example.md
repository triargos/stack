# Result: Step 3, Drizzle in the base and the `example` block

## Status
Done. `pnpm verify` passes all 4 scenarios (base, add-again, example, add-example) in about 1 minute.

## What exists now
- Base `packages/db`: `Db` (`src/db.ts`) is Drizzle `makeWithDefaults()` on one `PgClient.layerConfig` (redacted `DATABASE_URL`, `applicationName` = project name). `Db.layer` provides `Db`, `PgClient` and `SqlClient`. There is no type-parser config. Also in the package: `src/migrations.ts`, the `src/migrate.ts` entrypoint, `drizzle.config.ts` (schema `src/**/*-table.ts`) and `drizzle/`. Root scripts: `pnpm db:migrate`, `pnpm db:generate`.
- The server provides `Db.layer` and `DevIdentity` in `main.ts`. `GET /health` is unchanged, but the server now needs `DATABASE_URL` to start.
- `CurrentUser { userId, email, name }` and `IdentityMiddleware` (401 `UnauthenticatedHttpError`) live in `packages/contract`. `UserId` lives in domain. `apps/server/src/identity/dev-identity.ts` supplies a fixed user, so step 5 only replaces the `DevIdentity` line in `main.ts`.
- `catalog/blocks/example/`: one public module `example` (on `server`), plus four internal modules (`example-domain|application|contract|db`) that it requires on each layer package.
  - It edits through structured edits only: `Catalog.mergeLayer` adds `NoteController` to `Controllers` in `main.ts`, and `Catalog.typescript(...).callArgument` adds `NoteApi` to `HttpApi.make("api").add(...)`.
  - `packageJson()` adds the `./note` exports, dependencies and test scripts.
  - Contents: `Note`, `NoteId` (uuid brand), `NoteText` (not blank) with `createNoteText` returning a `Result`, `CreateNoteService` (uuidv7 id plus clock), the `NoteRepository` port, the `NoteViews.listNotes` query, the `note` table plus migration, and the Drizzle adapters. `POST /notes` returns 201 `{id}` or 422; `GET /notes` returns the notes.
- Generated tests: the rule (3 tests), the use case against an in-memory `NoteRepository` with `TestClock` (2), and the Drizzle repository plus views against `DATABASE_URL` (1, which migrates and deletes its own row). No lint rule is disabled for tests.
- Verify starts one `postgres:18-alpine@sha256:9ba5…` container on the first free port in 54340-54349, creates one database per scenario, and removes the container when the run ends. Example scenarios run: format, check, typecheck:tsc, db:migrate ×2, test, `/health`, and `POST /notes` then `GET /notes`, which must list the new note under `dev-user`.

## How to rerun the proof
```sh
pnpm install && pnpm verify    # needs Docker; prints PASS all 4 scenarios
```
Negative check I ran: I changed the dev user id in the template, and both example scenarios failed at the notes round trip. I then reverted the change.

## Decisions
- `CurrentUser` goes in contract next to the middleware that provides it (effect-ddd `http.md`: it "comes from the host's auth middleware"). Domain only has `UserId`.
- The block's files are reached through a `@repo/<layer>/note` subpath export, because no structured edit can add an `export` line to `src/index.ts`.
- One internal module per layer package, because a module contributes to the single target it is `on`.
- `BaseApp` declares a post-finalize script, `pnpm format`, and the catalog sets `finalizeScripts: "allow"`. Without `--trust` it is only listed, so verify runs `pnpm format` explicitly.
- The base migrations folder holds only a README. The example ships its generated migration `20261217130325_create_note`.
- The `require-service-make-layer` rule is off for `packages/db/src/**`: adapters there implement ports declared in application. `packages/db/src/migrate.ts` is now an allowed entrypoint.
- `DevIdentity` is a `Layer.succeed` of the middleware with no auth check, and only the server wires it.

## Findings
- Stack Effect's structured edits print imports with semicolons (`import { NoteApi } from "./note/note-api.ts";`), so `format:check` fails until `pnpm format` runs. Not reported upstream.
- `unicorn/require-module-specifiers` remains, narrowed to `packages/application/src/index.ts`, the only base package still `export {}`. Domain, contract and db now export something.
- Effect diagnostics forced several test shapes: `layer(...)` from `@effect/vitest` instead of `Effect.provide`, effect `Array.filter`, deterministic service keys even in tests, and no `yield*` inside call arguments.
- Drizzle `1.0.0-rc.6` keeps migrations in `drizzle/<timestamp>_<name>/{migration.sql,snapshot.json}`. `migrate()` with no migrations succeeds.

## Not verified
- `--trust` runs of the post-finalize `pnpm format`. Only the listed, skipped form ran.
- The published Pages catalog. Verify serves `dist/catalog.json` locally.
- CI on GitHub: verify now needs Docker on the runner. I did not push.
- A second aggregate added next to `note` (for example, a clash on the `./note` export pattern).
