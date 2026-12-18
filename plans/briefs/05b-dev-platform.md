# Step 4 rework: elternportal's dev platform, with HTTPS URLs (same branch and PR #4; append to `plans/results/05-alchemy-dev.md`)

Tim's decisions: replace our `dev/` internals with a copy of elternportal's generic dev platform, and share its machine-wide HTTPS proxy.

Read first, in `~/code/elternportal` at `origin/main` (read-only: `git show origin/main:<path>`, never check out or change that repo): `dev/README.md`, `dev/platform/**`, `dev/stack.ts`, the `dev` scripts in `package.json`, and PRs #1472 and #1474 (`gh pr view`).

## Goal
`pnpm dev` in a generated app prints `https://<branch>.<app>.localhost` (`https://<app>.localhost` on `main`) and the app answers there, through the same Caddy proxy elternportal's stages use.

## Build, in the generated app
1. `dev/platform/` is a copy of elternportal's `dev/platform/` at one recorded commit: stage, cli, Commands, containers, HostPort, Database, App, the Postgres tag and adapter, proxy, route, and whatever those need. Leave out what this app has no use for (Redis, object storage and Bucket, traces, secrets, references, the seeded baseline, scenarios, login) only where a file can go without editing the files that stay.
   - Keep the copied files as they are upstream, so a later update is a diff. Record the source commit, the files taken, and every local edit with its reason in `dev/platform/UPSTREAM.md`.
   - Treat `dev/platform/` as vendored code, like `tools/oxlint/anti-slop`: lint and format ignore it, the typecheck covers it. `dev/stack.ts` and anything else we write is linted as usual.
   - Take the Alchemy and other versions elternportal pins for it.
2. `dev/stack.ts` holds this app's facts: Postgres, the migrate command, the server (`node --watch`), its port, its route, the health check, and the commands. Our own `container.ts`, `host-port.ts`, `app.ts`, `stage.ts`, `postgres.ts` and `cli.ts` from the first pass go away where the platform covers them.
3. One proxy per machine, shared with elternportal: the same proxy stack, state folder, container and route-file format, unchanged. A machine that already runs elternportal's proxy must serve our routes from it, and the other way round. If the copy cannot stay compatible, stop and report.
4. Commands: `pnpm dev`, `pnpm dev stop`, `pnpm dev down`, `pnpm dev run <command…>`, `pnpm dev db psql`, `pnpm dev db reset`, `pnpm dev proxy trust`, `pnpm dev proxy down`; use the platform's own names and behaviour where they differ, and say so. The server gets the proxy's CA the way elternportal's does.
5. `AGENTS.md` and README in the app: the URL, `pnpm dev proxy trust` once per machine, that port 443 must be free or already held by this proxy.

## Build, in this repo
6. Verify's `dev-stack` scenario uses the HTTPS URL, trusting the proxy's CA for its own requests only. It must work on a machine where the proxy already runs (Tim's) and where it does not (CI, Linux): it never runs `proxy down` on a proxy it did not start, and never touches another stage's route. Same four things proved as now; no new checks.

## Stop rule
Stop and report, without a workaround, if: the Linux path fails in a way you cannot fix inside `stack.ts`; the platform needs edits beyond a handful of lines to drop the parts we leave out; or sharing the proxy would require changing elternportal.

Proof: `pnpm verify` green. Append a "Rework: dev platform" section to the result file, small commits on this branch, do not push, notify as before.
