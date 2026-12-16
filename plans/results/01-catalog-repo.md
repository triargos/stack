# 01-catalog-repo
Status: done (create from the standalone catalog gives an app that installs, type-checks and answers GET /health; the GitHub Actions run itself is not verified)
## What exists now
- `catalog/catalog.ts`: the entry, `Catalog.define("stack")` over a `definitions` list. `catalog/templates.ts`: `copyTemplates(dir)` / `copyTemplate(src, dest)`, always `createOnly`.
- `catalog/targets/<name>/<name>.ts` + `templates/`: `workspace` (Workspace target + `base-app` module), `package` (the one `package` kind), `domain`, `application`, `contract`, `db` (a `<name>-layer` module each, on `Package.named("<name>")`), `server` (Server target + `server-core` module).
- Generated app: `packages/{domain,application,db}` hold `export {}`; `packages/contract` holds `HealthApi` (`GET /health` -> `{status:"ok"}`) and `Api`; `apps/server` holds `HealthController` and `main.ts` (`HttpApiBuilder.layer(Api)`, `NodeHttpServer.layerConfig`, `PORT` default 3000). Root scripts `typecheck`, `start`.
- `scripts/build.ts` (`pnpm build` -> `dist/catalog.json`), `scripts/catalog-document.ts` (build + createOnly guard), `scripts/verify.ts` (`pnpm verify`), `scripts/verify/`: `scenarios.ts` (data), `checks.ts`, `scenario.ts` (types, runner), `command.ts`, `catalog-server.ts`, `verify-run.ts`.
- `.github/workflows/ci.yml`: install (frozen), lint, format:check, typecheck, verify. `README.md`.
## How to rerun the proof
`pnpm install && pnpm lint && pnpm format:check && pnpm typecheck && pnpm verify` (about 9 s warm; 2 scenarios, 20 checks, all PASS). Also passed from a fresh clone with `CI=true`.
Negative runs done by hand (then reverted): a type error in `main.ts` -> FAIL typecheck, SKIP the rest, exit 1; `main.ts` = `process.exit(3)` -> FAIL "server exited 1 before answering"; `--target nope/` -> FAIL create; `createOnly: false` -> `pnpm build` fails listing every file.
## Decisions
- Layout: one folder per definition under `catalog/targets/`, its files in `templates/` beside it, copied with `copyAll`. Blocks go to `catalog/blocks/<block>/` the same way. Adding one takes a definition file, a template folder and one line in `definitions`. Turned down: auto-discovery by directory scan (hidden registration, dynamic import under jiti).
- `createOnly` is enforced in structure: `pnpm build` fails if any `file` contribution lacks it. Only top-level contributions are checked; a `forEach` group is not inspected yet.
- Dependency directions live in the definitions, not the templates: each layer module and `server-core` lists `requiresModule` + `packageJson().workspace("@repo/x")` per dependency. Turned down: role-based `packageName` tokens (one fewer literal, but adds roles a recipe could rebind).
- `base-app` only `requiresModule(ServerCore, { on: Server.named("") })`; that pulls the server target and every layer (the dry-run blueprint shows `[required-target]`). The spike's extra `requiresTarget` is not needed.
- Module ids `<layer>-layer`, `server-core`, `base-app`; catalog id and CLI name `stack`.
- The health endpoint lives in `contract` (so contract has real content and the server imports it); `getHealth` in group `health`, effect-ddd file names (`health-api.ts`, `health-controller.ts`).
- `create` needs a `--target`; verify uses `--target server/` (no module). `--typescript 7`, `--package-manager pnpm`, `--no-git`, `--yes`, no `--trust`; verify runs `pnpm install` itself.
- Verify is Effect code (`effect/process` spawner, `NodeHttpServer.make` on port 0, `FetchHttpClient`). A scenario stops at its first failing step and prints the rest as `SKIP` (not a PASS/FAIL line, because they did not run). Exit code 1 on any failed scenario. Each run uses a fresh `mktemp` dir and `XDG_CACHE_HOME`; all command output goes to `verify.log` there; FAIL lines show the last 25 lines.
- A second scenario `add-again` (create, then `add --target server/`) exercises the `add` path, which no block uses yet: 0 created, 0 modified, app still green.
- The catalog project: pnpm 12.9.1, Node 26 (CI 26.12.1), TS 7.0.2 `tsc`, oxlint 1.96.0 (anti-slop's pin) with `--deny-warnings`, oxfmt 0.81.0 (same release day), no semicolons, width 110. No vitest (nothing to unit test yet). Actions pinned by commit SHA.
- Generated app: effect / @effect/platform-node 4.2.1, @types/node 26.6.11, TS 7.0.2 with plain `tsc` (effect-tsgo is step 2); `engines.node ">=26"`.
## Findings
- `pnpm-workspace.yaml` in the app no longer needs `minimumReleaseAgeExclude: effect@4.2.1` (now 10 days old). The catalog project keeps the exclude for stack-effect 0.30.0 / author 0.15.0 (released yesterday).
- A re-`add` re-plans the whole base but reports "Created 0, Modified 0, Skipped 5": createOnly works.
- The CLI's "Next Steps" says `pnpm run dev` after `add`; that script arrives in step 4.
- CI sets pnpm's frozen-lockfile default, so the app install must pass `--no-frozen-lockfile`.
- The CLI's echoed "Create command" drops `--typescript 7`, but `stack.effect.json` records `"typescript": "7"`.
- An app created by `pnpm verify` records a dead loopback URL in `stack.effect.json`; hosting is still open.
- Node runs the workspace packages' `.ts` sources directly because pnpm symlinks resolve outside `node_modules`.
## Not verified
The GitHub Actions workflow on GitHub (only a local clone with `CI=true`); a cold pnpm store; hosting at https; Linux (ran on macOS).
