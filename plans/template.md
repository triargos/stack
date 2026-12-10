# Internal app template: stack and spikes

## Context

A template repo for internal full-stack apps (handoff of Dec 9). This plan fixes the stack and covers the first slice only: the spikes that prove it. Scaffold, example app and deploy get their own plans after the checkpoint.

## Stack

| Layer | Pin | Note |
|---|---|---|
| Runtime | Node 26, pnpm 12.9, single package | |
| Core | `effect@4.2.1` | cluster and workflow unused |
| API | `effect/http-api` | one endpoint per use case |
| UI | `effect/ui`, `effect/ui/html`, `effect/ui/kit` | inside `effect`; no snapshot |
| Live data | `@rowcast/core@0.0.1-beta.0` | HttpApi + SSE, `effect-ui` adapter |
| Persistence | Postgres 18, `drizzle-orm@1.0.0-rc.6` on `@effect/sql-pg` | `drizzle-orm/effect-postgres` |
| Architecture | `effect-ddd` skill + `aggregate`, `check-rules`, `match-tag` | vendored at one tag |
| Identity | Authentik; token verified with `effect/jose` | proxy header and bearer |
| MCP | `effect/ai` `McpServer` | bearer token from Authentik |
| Tooling | TS 7.0.2, `effect-tsgo tsrs`, oxlint + `tsrslint`, oxfmt, vitest | rowcast's setup |
| Deploy | one image, Traefik, GitHub Actions | |

## Decisions

- Layout follows the skill: `src/<module>/{domain,application,view,infrastructure,http}`, `src/lib`, `src/shared`. Rejected: the handoff's layer-first folders.
- Identity is the user only: `CurrentUser = { userId, email, name }`. No permission port, roles or organization scope in the template; the local skill says how an app adds them.
- One contract for every caller: the app verifies a token signed by the identity provider. Rejected: trusting plain proxy headers; Better Auth inside each app.
- Authentik for the reference deploy. Cost: no resource indicators, so MCP token audience binding is weaker than with Keycloak.
- Example app: requests board; only the submitter closes a request; one fixed-key audience until rowcast has `Audience.Public`.
- Drizzle repository and view pages go upstream into `effect-ddd`. The template's local skill holds only rowcast wiring, `effect/ui` conventions and the deploy contract.
- Skill and helpers are committed at one recorded tag; `check` fails when they differ from it.
- No effect-machine in this version.
- Postgres only. Rejected: SQLite (second dialect for every repository, no rowcast storage); PGlite as an embedded option.
- Later, after the template: a small generator that switches adapters at the ports only (identity, roles, MCP, deploy preset). The core stays locked. Until then identity and roles stay strictly behind their ports, and Traefik lives only in the reference Compose file.

## Steps

Each spike is throwaway code in `spikes/<name>/` and one result file in `docs/decisions/`.

Each spike runs as its own Opus agent in a Rex block, so you can watch and step in:
`rex run --label <name> --cwd spikes/<name> --keep-open -- pi --model anthropic/claude-opus-5-5 @BRIEF.md`.
I write each `BRIEF.md` (claim to prove, pins, stop rule, result file), start the blocks, follow them with `rex capture` and `rex wait`, and check each result myself before the checkpoint. The `rex` CLI covers this; rex-sdk is not needed yet.

- Wave 1, in parallel: 1, 2, 4, 5. Each has its own folder, Compose project and ports.
- Wave 2: 3 (after 1 and 2), 6 (after 5, on its Authentik).

- [x] 1 `drizzle-rowcast-transaction`: a Drizzle write and `AppSync.publish` commit and roll back together on one `PgClient`; rowcast's `sync_*` reads still work with Drizzle's raw date type parsers.
- [x] 2 `effect-ui`: one component, one route, one query; `@effect/ui-devtools` MCP server reachable from the local agent.
- [x] 3 `rowcast-end-to-end`: one view, the fixed-key audience, one optimistic action over HttpApi + SSE with the `effect-ui` adapter; two browser tabs.
- [x] 4 `typecheck-speed`: cold and incremental time with `effect-tsgo tsrs`.
- [x] 5 `authentik-identity`: Traefik forward auth through Authentik; the app verifies the forwarded token against Authentik's keys and decodes `CurrentUser`; two apps with different login options.
- [x] 6 `mcp-auth`: an `McpServer` endpoint with one tool; an MCP client signs in through Authentik and calls it as the same `CurrentUser`.
- [ ] Checkpoint: report results.

Stop rules: 1 fails → Effect SQL in repositories. 2 fails → React with effect-atom. 5 fails → oauth2-proxy with plain headers. 6 fails → MCP leaves this version; identity stays bearer-capable. Stop and report on any of them; no patching around.

## Verification

- Each spike has one test or script that shows its claim, named in its decision file.
- Spike 1 and 3 run against a real Postgres 18 in Docker.
- Spike 3, 5 and 6 are checked in a browser or with a real MCP client, not only in process.
