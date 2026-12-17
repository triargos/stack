# Step 2: tooling in the generated app (branch `step-2-tooling`, result `plans/results/02-tooling.md`)

Read first: `plans/template.md`, `plans/results/01-catalog-repo.md`, `docs/decisions/0004-typecheck-speed.md` and its spike `spikes/typecheck-speed`, and https://github.com/k-mistele/anti-slop (README, `skills/install-anti-slop`, `docs/modes.md`). rowcast at `/Users/tim/code/sync-engine` already runs a vendored anti-slop with `effect-tsgo tsrs`; read its setup, do not copy its pins blindly.

## Goal
Every app the catalog creates comes with typecheck, lint, format and test set up, strict from the first commit, and one `pnpm check` that runs them all. The catalog proves the rules are active.

## Build
1. Pins: settle one set for the generated app and record why. anti-slop is tested with `oxlint@1.96.0`, `@oxlint/plugins@1.96.0`, `tsrs@7.1.0-beta.tsrs8`, `@effect/tsgo@0.74.4`; our spikes ran `typescript@7.0.2` and `@effect/tsgo@0.63.0`. Prefer anti-slop's tested set when our code works on it.
2. Typecheck with `effect-tsgo tsrs` across the workspace, with the tsconfig findings of 0004 (`incremental`, a plain `tsc` fallback script, the editor patch).
3. Lint: oxlint with anti-slop vendored as source into `tools/oxlint/anti-slop/` at one recorded commit (keep its LICENSE and UPSTREAM files; record the commit in a file beside it). On: its core rules, Effect rules, Fowler AST rules, the landmines, ai-guard, enfect and `oxlint-plugin-effect` wrappers. Off and not copied: Jev rules, diff rules, XState rules (they call paid models or do not apply). Add the `integrity` script if it runs without a model call.
4. Boundary rules from 0004, adapted to packages: package dependencies already stop cross-layer imports, so keep only what they cannot: `drizzle-orm` only in `packages/db`, `process.env` only in config files, `Effect.run*` only in entrypoints and tests, raw `fetch` only in adapters. Put the two custom rules in `tools/oxlint/boundaries/`. Skip any rule anti-slop already covers and say which.
5. Format with oxfmt; tests with vitest (`@effect/vitest`), one real test in the base (the health endpoint through `HttpApi`, in process).
6. Root scripts in the generated app: `typecheck`, `lint`, `format`, `format:check`, `test`, `check` (all four). The base code from step 1 must pass every rule without a disable comment; change the base code, not the rule. If a rule cannot be met by reasonable code, turn it off in the config with a one-line reason and list it in the result.
7. Verify: every scenario runs `pnpm check` in the generated app. Add negative checks that prove the rules fire: for each rule family (anti-slop core, anti-slop Effect, each boundary rule, an `effect(...)` typecheck diagnostic) write one violating file into the generated app and expect `pnpm lint` or `pnpm typecheck` to fail on exactly that rule.
8. Hosting: a GitHub Actions workflow that builds `dist/catalog.json` and deploys it to GitHub Pages on push to `main` (the repo `triargos/stack` is public). The main agent enables Pages after merge. README: the real `create` command with the Pages URL.

## Not in this step
Drizzle, Alchemy, identity, any block. Changing the catalog project's own lint setup.

## Stop rule
If anti-slop's rules cannot run on the generated app with the pins that `effect-tsgo` needs, stop and report the conflict; do not drop rule families silently to get green.
