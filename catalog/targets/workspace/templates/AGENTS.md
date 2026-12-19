# {{stack:projectName}}

An Effect 4 monorepo. Design and build features with the effect-ddd skill in `.agents/skills/effect-ddd/` (`.claude/skills` links to it; `skills-lock.json` pins its commit).

## Commands

- `pnpm dev`: starts the machine's PostgreSQL and HTTPS proxy with Docker Compose, creates and migrates this checkout's database, and runs the server in watch mode at `https://<branch>.<app>.localhost` (`https://<app>.localhost` on `main`). Run it in the background and wait for the line `<app> answers at <url>`. Ctrl-C or `pnpm dev stop` stops the server; the services keep running. It needs Docker with Compose v2.24 or newer, port 443 free or held by the machine's dev proxy, and no `.env` file. `dev/README.md` has the details.
- `pnpm dev run <command…>`: runs a command with the app's environment (`DATABASE_URL`, `BASE_URL`, `NODE_EXTRA_CA_CERTS`) once `pnpm dev` has started. Tests that use the database run as `pnpm dev run pnpm test`.
- `pnpm dev psql`: opens psql on the app's database; its arguments pass to psql (`pnpm dev psql -c '\dt'`). `pnpm dev migrate` applies pending migrations; `pnpm dev reset` replaces the database with an empty one and migrates it.
- `pnpm dev down`: removes this checkout's database and route. Stop `pnpm dev` first. `pnpm dev describe` lists every dev command.
- `pnpm dev proxy trust`: once per machine, so browsers trust the HTTPS URL (macOS keychain).
- `pnpm check`: format check and lint (Vite+, with the Effect rules), then typecheck. No tests.
- `pnpm format`, `pnpm lint`, `pnpm typecheck` run one of those; `pnpm integrity` fails a branch that weakens the checks.
- `pnpm test`: vitest in every package.
- `pnpm db:generate`: writes a migration from the `packages/db/src/*-table.ts` files. `pnpm dev` applies it.

## Hooks

- After every edit, Claude Code and Pi run `pnpm format`; read the file again before the next edit.
- Before the agent stops, they run `pnpm check` and hand back what fails.
- Claude Code runs them from `.claude/settings.json`; Pi from `.pi/extensions/lint.ts`, only once the project is trusted (`/trust`). Without hooks, run `pnpm check` before you finish.

## Where the skill's folders live here

| Package             | Holds                                                                                                                                                                                                                                                                                                            | Imports              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `packages/domain`   | per module: aggregate, rules, errors, and the repository port (`<module>/<module>-repository.ts`). Pure.                                                                                                                                                                                                         | nothing              |
| `packages/db`       | the `Db` service, table definitions (`src/<module>-table.ts`), migrations, the migrate entrypoint                                                                                                                                                                                                                | nothing              |
| `packages/contract` | everything a client sees, the skill's `http/` API side: `<module>-api.ts` (endpoints, payloads), `<module>-http-errors.ts`, the view schemas (`<module>-view.ts`), `Api`, and the identity middleware with `CurrentUser`. The web app builds its client from this package alone, so it holds no server-only code | domain               |
| `packages/modules`  | per module, the skill's folders: `application/` (use cases), `view/` (views port), `infrastructure/` (Drizzle adapters)                                                                                                                                                                                          | domain, contract, db |
| `apps/server`       | the skill's `http/` controllers with their error mapping (`<module>/<module>-controller.ts`), the identity adapter, and the wiring in `src/main.ts`                                                                                                                                                              | all                  |

Only `packages/db` and `packages/modules/src/<module>/infrastructure/` may import `drizzle-orm` or `@repo/db/*`; lint enforces it.

Persistence is Drizzle where the skill's pages show Prisma. When the `example` block is installed, `packages/modules/src/note/infrastructure/drizzle-note-repository.ts` and `drizzle-note-views.ts` are the reference adapters, and the `note` module is the reference slice.

## Imports

Import through a package subpath (`@repo/domain/note`, `@repo/contract/api`, `@repo/db/db`), never a package root: no package has a `"."` export or a root `index.ts`. A domain module may have one `index.ts` behind its subpath; everywhere else `package.json` `exports` names each file a consumer needs.
