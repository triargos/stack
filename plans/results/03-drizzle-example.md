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

## Rework (`plans/briefs/03b-rework.md`)
Status: done. `pnpm verify` passes the same 4 scenarios, and so do the root lint, format check and typecheck.
- **No barrel files:** no package has a `"."` export or a root `index.ts`, and the `require-module-specifiers` exemption is gone. Subpaths: `@repo/domain/{user,note}` (`note/index.ts` is the only index), `@repo/contract/{api,health,identity,note-http-errors}`, `@repo/db/{db,note-table}`, `@repo/application/{create-note-service,note-views,drizzle-note-views}`. Identity is one file, `contract/src/identity.ts`.
- **Layering:** `db` holds `Db`, the tables (`src/<module>-table.ts`), migrations and migrate, and imports nothing. `NoteRepository` is in `domain/src/note/`. `application/src/note/` has `{application,view,infrastructure}/`, with row mapping in each adapter. `CreateNoteService` has `make`, `layerNoDeps`, and `layer` (which provides `DrizzleNoteRepository.layer` and `SecureRandom`). The adapters are `{ layerNoDeps, layer }` objects, as in elternportal. `NoteController` provides `CreateNoteService.layer` and `DrizzleNoteViews.layer`.
- **Lint:** `drizzle-orm` and `@repo/db*` are allowed only in `packages/db/**` and `packages/application/src/**/infrastructure/**`, and `require-service-make-layer` is off only in the latter. The `db` exemption is gone because `Db` passes the rule. No new exemption.
- **Skill:** `.agents/skills/effect-ddd/` is effect-ddd at `6eac1ae`, byte-identical to elternportal's copy. `skills-lock.json` is elternportal's; skills@1.11.0's `computeSkillFolderHash` recomputes the same `computedHash`. `AGENTS.md` covers the commands, the layer table, Drizzle-for-Prisma with the example adapters as reference, and the import rule. oxfmt ignores the skill and the lock.
- **Verify:** new layer dependencies; a check that `.claude/skills/effect-ddd/SKILL.md` resolves; add-example installs before the `add`, as a user would; the notes check requires the POST answer to be the dev user's note and identical in `GET /notes`.
- **Decision, `.claude/skills`:** a catalog contribution cannot be a symlink (the author build "rejects … symlinks"). So the root `prepare` runs `[ -e .claude/skills ] || (mkdir -p .claude && ln -s ../.agents/skills .claude/skills)`, and `pnpm install` makes elternportal's link. I rejected a finalize script (it needs `--trust`, which CI cannot pass because of the frozen lockfile) and a second copy of the skill (it would drift).
- **Decision, matching the skill:** ids are `noteId`; `POST /notes` answers 201 with the note read back via `NoteViews.getNoteById` (which adds `NoteNotFoundError` and a 404 HTTP error); the insert is `insertNote({ after })`; errors map through `noteHttpErrorFromNoteError` with `Match.valueTags`, not `matchTag`, which is a `lib/` helper.
- **Decision, the view is `Note`:** `contract` sees only `domain`, so the response schema cannot be an application type. A separate `NoteView` waits for the first field the API shows differently.
- **Decision, insert failures die:** the server generates the id (uuidv7), so `insertNote` has no expected clash and no `NoteChangedConcurrentlyError`.
- **Decision, no `Db.layer` in the server:** the lint rule keeps `@repo/db` out of `apps/server`. Each adapter's `.layer` provides `Db.layer`, and memoization builds it once: after a POST and a GET through both adapters, `pg_stat_activity` showed one `app` connection. The base server now starts without `DATABASE_URL`.
- **Decision, adapter test:** it imports neither `@repo/db` nor `drizzle-orm`, since that would need a new exemption for `test/`. It needs `pnpm db:migrate` first, uses fresh ids, and leaves its rows. The base `application` package is empty; `"files": []` in the package tsconfig stops tsc failing on no inputs.
- **Findings:** pnpm skips `prepare` on an up-to-date install, so the link comes from the first install or `pnpm run prepare`. oxfmt formats markdown, which would break the lock hash. Negative check: a broken view row mapping (`createdBy` ← `text`) failed the adapter test.
- **Not verified:** `npx skills update` on the vendored copy; `prepare` on Windows (it is a POSIX shell command).
