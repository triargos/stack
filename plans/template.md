# Effect stack: a Stack Effect catalog of blocks

## Context

The goal changed from one template repo to a stack you install and extend: `create` gives a running full-stack Effect app, `add <block>` adds a capability (web UI, live data, auth, email, MCP, workflows). Apps are written by agents and semi-technical people, so every step must run from flags and leave a workspace that installs, type-checks and starts with `pnpm dev`.

Nine spikes back this plan: decisions `0001`–`0009`; `0010` records the dev stack's move to Compose. The numbered decisions are in git history (`docs/decisions` at `eec2584`). The stack and spike plan this file replaced is in git history (`937e6e2`).

## Shape

- This repo is a **standalone Stack Effect catalog** (`stack-effect@0.30.0`, `@stack-effect/author@0.15.0`). It does not load the official catalog. Rejected: extending official (about 5 of ~90 modules fit, its modules would appear in our `add` menu, target names clash, it changes weekly); a shadcn registry (cannot edit existing files).
- The generated app is a pnpm monorepo, one package per layer:

| Target | Holds | May import |
|---|---|---|
| `packages/domain` | per module: aggregate, rules, errors, the repository port. Pure. | nothing |
| `packages/db` | the `Db` service, table definitions, migrations | nothing |
| `packages/contract` | everything a client sees: the `HttpApi` (endpoints, payloads, HTTP errors), the view schemas, the identity middleware with `CurrentUser`; no server-only code, so the web app builds its client from it alone. Later row schemas for live data | domain |
| `packages/modules` | per module, the skill's folders: `application/` (use cases), `view/` (views port), `infrastructure/` (Drizzle adapters); later workflows | domain, contract, db |
| `apps/server` | controllers, error mapping, identity adapter, wiring | all packages |
| `apps/web` (block) | `effect/ui` app | contract |
| `apps/runner` (block, later) | workflow engine | modules |

Adapters live in `packages/modules` because a use case's `layer` names its default adapter and the adapter implements a port: across two packages that is a cycle. Imports are subpaths (`@repo/domain/note`); no barrel files.

- Prerequisites for an app author: node, pnpm, git, Docker with Compose v2.24 or newer.

## Base (what `create` always gives)

- Workspace: Node 26, pnpm 12.9.1, TS 7 with `effect-tsgo tsrs`, oxfmt, vitest. Every dependency pinned exactly.
- Lint: oxlint with [k-mistele/anti-slop](https://github.com/k-mistele/anti-slop) vendored into `tools/oxlint/anti-slop/` at one recorded commit (it is source to copy, not an npm package): its core, Effect, Fowler, landmines, ai-guard, enfect and `oxlint-plugin-effect` rules, and the `integrity` script. Not the Jev and diff rules (paid model calls). Plus our layer-boundary rules, and rules for `process.env` and `Effect.run*` if anti-slop does not already cover them.
- `effect@4.2.1`, `HttpApi` with a health endpoint. The layer packages start empty.
- Postgres 18 with `drizzle-orm@1.0.0-rc.6` on one shared `@effect/sql-pg` `PgClient` layer.
- Dev: `pnpm dev` is a small Effect CLI (`dev/cli.ts`) over Docker Compose: one PostgreSQL 18 per machine with a database per checkout (created when missing, then `pnpm db:migrate`), the machine's shared Caddy proxy on 443, and the server on the host in watch mode at `https://<branch>.<app>.localhost`. No `.env`; `pnpm dev run` hands the environment on. Replaces the Alchemy stack (0010).
- Ports pick their adapter by `APP_ENVIRONMENT` (`development` | `production`).
- `CurrentUser = { userId, email, name }` and the identity middleware seam. The adapter comes from the identity block chosen at create.
- The `effect-ddd` skill and helpers vendored at one tag, `AGENTS.md`, README.

## Blocks

| Block | Adds | Needs | Proof |
|---|---|---|---|
| `identity-dev` | fixed fake user; refuses to start in production | | |
| `identity-better-auth` | Better Auth on the app's `PgClient` via `better-auth-effect@1.0.2`; magic link, GitHub; 12 stock tables in `public`; login and consent pages | `email` | 0007, 0009 |
| `identity-authentik` | verifies the forwarded or bearer token; register script | Authentik deploy | 0005 |
| `example` | one aggregate through every layer: `Note { id, text, createdBy, createdAt }`, one command (create; rule: text not empty), one list query, tests | | |
| `email` | `EmailService` port (`sendEmail`); Resend in production, file outbox in development | | 0007 |
| `web` | `apps/web` on `effect/ui`, served by the server; the demo is `notes-page` | | 0002, 06-web |
| `live` | rowcast in its own `rowcast` schema, HttpApi + SSE, `effect-ui` adapter | `web` | 0001, 0003 |
| `mcp` | `/mcp` with `effect/ai` `McpServer`, same `CurrentUser` | an identity block | 0006, 0007 |
| `workflows` | `apps/runner`, `Workflow`/`Activity` in `modules` | deferred | none |
| `deploy` | Dockerfile, Compose with Traefik, GitHub Actions | deferred | 0005 |

Blocks are wiring only. A block's demo (a page in `web`, a live list in `live`, a tool in `mcp`) is a separate small module that requires `example`. The verify script always adds `example`. Each block ships a skill page saying how to use it.

## Decisions

- Identity is chosen at `create` and fixed. Switching provider later is agent work, described in a skill page. Reason: Stack Effect stores no record of installed blocks and has no `remove`, so a stub cannot be swapped out (0008). Rejected: a dev stub that a block replaces.
- Identity is the user only. No roles, organizations or permission port; a skill page says how an app adds them.
- Better Auth uses `better-auth-effect` (one maintainer). Fallback if it goes stale: Better Auth's own `pg` pool, proven in 0007; only the block's wiring changes.
- Postgres only. Rejected: SQLite, PGlite as runtime.
- rowcast tables live in the schema `rowcast` (built on branch `table-schema` of sync-engine, not yet verified here).
- Workflows on Effect cluster matter but come after base, web and auth. `packages/modules` exists from the start so they fit without a move.
- No effect-machine in this version.

## What the catalog must do (from 0008)

- Mark every target and block file `createOnly`; otherwise a later `add` overwrites hand edits and earlier block wiring. Cost: catalog updates never reach existing apps.
- Hang the base off `workspace.requiredModules` and a `base-app` module, because `init` takes no target.
- Name a pulled-in target's required modules in the dependent module; they do not attach on their own.
- Layer packages use the `package` kind so they get `@repo/<name>`.
- Serve the catalog from a stable https URL; it is saved in each app's `stack.effect.json`.
- `add` needs `--trust` to run install and finalize scripts.
- No `remove` or `update` exists. Removing a block is agent work.

## Open

1. Identity without a capability: with the `identity` capability unpinned, `init` and every later `add` fail as ambiguous unless the provider is restated. My plan: no capability; the three identity blocks are plain modules, the README gives one `create` command per provider, and the server fails to type-check without one.
2. Settled: the documented `create` includes `web`; it stays a block.
4. The catalog's https URL. The repo is `github.com/triargos/stack` (not created yet).
5. anti-slop pins `oxlint@1.96.0`, `tsrs@7.1.0-beta.tsrs8` and `@effect/tsgo@0.74.4`; our spikes ran on TypeScript 7.0.2. Step 2 settles one set of pins and whether all its rules pass on our base code.
6. Where workflows run (in the server, one runner, or a cluster), when that block starts.

## Steps

Each step ends with the catalog's verify script green: from an empty directory it runs `create` and every `add` sequence we support, then install, typecheck, lint and tests in the generated app (the script from `spikes/catalog` grown up).

- [ ] 1 Catalog repo: author setup, hosting, the verify script, CI.
- [ ] 2 Base workspace and tooling; the two custom lint rules.
- [ ] 3 Base app: layer packages, server, Drizzle; the `example` block and its tests.
- [ ] 3b Vite+ for lint and format, with the Effect diagnostics as lint rules; format-on-edit and lint-before-stop hooks for Claude Code and Pi.
- [x] 4 Dev stack: `pnpm dev` and its commands, on Docker Compose and an Effect CLI (0010; it began on Alchemy).
- [ ] 5 `identity-dev`, `email`, `identity-better-auth`.
- [x] 6 `web`, and its demo `notes-page`; the API moved under `/api` (plans/results/06-web.md).
- [ ] 7 `live`, after the rowcast `table-schema` build is verified and spikes 1 and 3 rerun against it.
- [ ] 8 `mcp`.
- [ ] 9 `identity-authentik` and `deploy`.
- [ ] 10 Skill pages, `AGENTS.md`, README; Drizzle pages upstream in `effect-ddd`.
- [ ] 11 Cold test: a fresh agent builds a small app from the README alone.
- [ ] Later: `workflows`, after its own spike.

## Verification

- The verify script per step, as above.
- Steps 4 to 9 also run the generated app: `pnpm dev`, then a browser or MCP client test against it.
- Step 11 is the acceptance test.
