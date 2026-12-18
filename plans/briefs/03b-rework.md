# Step 3 rework (same branch, append to `plans/results/03-drizzle-example.md`)

Tim reviewed PR #2. Three changes, one rework. Read `~/code/elternportal/.agents/skills/effect-ddd/` (the current skill: SKILL.md, use-cases.md, repository.md, views.md, http.md, testing.md) before you start; the generated code must match it.

## 1. No barrel files
- Every import goes through a subpath: `@repo/domain/user`, `@repo/domain/note`, `@repo/contract/identity`, `@repo/contract/health`, `@repo/contract/api`, `@repo/db/db`, and so on. No root `index.ts` in any package, no `"."` export.
- At most one `index.ts` per domain folder (`packages/domain/src/note/index.ts` behind `@repo/domain/note`). Elsewhere export the files a consumer needs by name; choose the smallest export map that reads well.
- Remove the `unicorn/require-module-specifiers` exemption; no `export {}` file remains.

## 2. Adapters move into `packages/application`; `packages/db` needs no other package
The skill's `layer` names its default adapter, and the adapter implements a port. Across two packages that is a cycle. So:

| Package | Holds | Imports |
|---|---|---|
| `packages/domain` | per module: aggregate, rules, errors, and the repository port (skill: `domain/<type>-repository.ts`) | nothing |
| `packages/db` | the `Db` service, table definitions, migrations, the migrate entrypoint | nothing |
| `packages/application` | per module, the skill's folders: `application/` (use cases), `view/` (views port and view schemas), `infrastructure/` (Drizzle repository and views adapters) | domain, db |
| `packages/contract` | as now | domain |
| `apps/server` | as now | all |

- A use case follows the skill, in the form anti-slop's `require-service-make-layer` accepts: `make` holds the logic; `static readonly layerNoDeps = Layer.effect(this, this.make)`; `static readonly layer = this.layerNoDeps.pipe(Layer.provide(DrizzleNoteRepository.layer))`. Adapters expose `.layer` as the skill's `PrismaAbsenceRepository.layer` does. The server provides `CreateNoteService.layer` and composes as little as the skill's http page shows.
- Tests of a use case build from `layerNoDeps` with a fake in `test/`.
- Lint: `drizzle-orm` and `@repo/db/*` may be imported only in `packages/db/**` and `packages/application/src/**/infrastructure/**`. `require-service-make-layer` is off only for `packages/application/src/**/infrastructure/**` (adapters implement a port another file declares); drop the `packages/db/src/**` exemption if `Db` passes the rule. No other new exemption; if you need one, stop and report.
- Row mapping (domain type to row and back) lives with the adapter.
- Update the verify script's dependency expectations and the README.

## 3. Vendor the effect-ddd skill, as elternportal does
- In every generated app: `.agents/skills/effect-ddd/` (all pages), `skills-lock.json` in the form `npx skills` writes (source `timzolleis/effect-ddd`, the commit you vendored), and `.claude/skills` pointing at `../.agents/skills`. See `~/code/elternportal` for the three pieces. If a catalog file contribution cannot create a symlink, say so and use the nearest thing that Claude Code and pi both read.
- A root `AGENTS.md` in the generated app, short: the commands (`pnpm check`, `pnpm test`, `pnpm db:migrate`, `pnpm db:generate`), the table above as "where the skill's folders live here", that persistence is Drizzle where the skill's pages show Prisma (point at the example block's adapter as the reference when it is installed), and the import rule (subpaths, no barrels).
- The skill's `lib/` helpers (`aggregate`, `check-rules`, `match-tag`) are not needed by `Note`; do not add them.

## Proof
`pnpm verify` green with the same four scenarios. Do not add rejection checks. Append a "Rework" section to the result file (what changed, decisions, findings), commit in small commits on this branch, do not push, then notify as before.
