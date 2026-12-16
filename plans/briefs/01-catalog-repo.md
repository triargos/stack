# Step 1: catalog repo (branch `step-1-catalog-repo`, result `plans/results/01-catalog-repo.md`)

Read first: `plans/template.md`, `docs/decisions/0008-catalog.md`, and the spike `spikes/catalog` (its catalog source and `scripts/verify.ts`).

## Goal
This repo becomes a buildable Stack Effect catalog with a verify script and CI. The catalog content is the smallest thing that proves the pipeline; steps 2 and 3 fill it in.

## Build
1. Repo setup for the catalog project itself: `package.json` (pnpm 12.9.1, Node 26), TypeScript, oxlint and oxfmt, vitest if you need it. `stack-effect@0.30.0` and `@stack-effect/author@0.15.0` (the author package pins `effect` to 4.2.0 for this project; generated apps use 4.2.1).
2. Catalog source with one file per target or block, and templates beside it, laid out so a later step adds a block by adding one definition file and one template folder. Targets: `workspace`, `packages/domain`, `packages/application`, `packages/contract`, `packages/db`, `apps/server`, with the dependency directions from the plan's table. Template contents are minimal but real: each package type-checks, the server starts and answers `GET /health` with `effect@4.2.1` `HttpApi`. No Drizzle, no lint setup in the generated app, no identity yet.
3. Apply every rule in the plan's section "What the catalog must do (from 0008)".
4. `pnpm build` writes the catalog document. `pnpm verify` builds it, serves it on a free loopback port, runs `create` into an empty temp directory with flags only, then in the generated app: install, typecheck, start the server, call `/health`. It prints one PASS or FAIL line per check and exits non-zero on any failure. Structure it so later steps add a scenario (a `create` plus a sequence of `add`s plus checks) as data, not as new script code.
5. GitHub Actions workflow that runs lint, typecheck and `pnpm verify` on push and pull request.
6. README: what this repo is, how to build and verify, how to add a block (short).

## Not in this step
Hosting the catalog at an https URL (open decision). anti-slop, `effect-tsgo`, Drizzle, Alchemy, identity, any block.

## Stop rule
If `create` from the standalone catalog cannot produce a server that starts, stop and report what blocks it.
