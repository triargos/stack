# {{stack:projectName}}

An Effect 4 monorepo. Design and build features with the effect-ddd skill in `.agents/skills/effect-ddd/` (`.claude/skills` links to it; `skills-lock.json` pins its commit).

## Commands

- `pnpm check`: lint, format check, typecheck. No tests.
- `pnpm test`: vitest in every package. Database tests need `DATABASE_URL`, migrated.
- `pnpm db:migrate`: applies `packages/db/drizzle/` to `DATABASE_URL`.
- `pnpm db:generate`: writes a migration from the `packages/db/src/*-table.ts` files.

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
