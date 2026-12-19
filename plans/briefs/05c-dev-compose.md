# Dev stack on Docker Compose and a direct Effect CLI (replaces the Alchemy dev platform)

elternportal replaced its Alchemy dev platform with Docker Compose files and a small Effect CLI (PR #1482, merged as `23725a4c4`). Tim wants the same here. This reverses the earlier "Alchemy in the base, no Compose" decision.

Read first, in `~/code/elternportal` at `origin/main` (read-only: `git show origin/main:<path>`; never check out or change that repo): every file under `dev/`, the `dev` script in `package.json`, and `gh pr view 1482`. Then read what we have: `catalog/targets/workspace/templates/dev/`, `plans/results/05-alchemy-dev.md`, the `dev-stack` scenario in `scripts/verify/`.

## Goal
In a generated app `pnpm dev` starts its services with Docker Compose, migrates, runs the server on the host in watch mode, and prints `https://<branch>.<app>.localhost` (`https://<app>.localhost` on `main`) once `/health` answers over HTTPS. No Alchemy anywhere.

## Build, in the generated app
1. `dev/` follows elternportal's new shape, file for file where the file has a counterpart here: the Compose files (services, proxy, proxy Linux override, Caddyfile; a per-worktree file only if something per-worktree remains), `cli.ts`, `compose.ts`, `database.ts`, `environment.ts`, `names.ts`, `proxy.ts`, `stage.ts`, `start.ts`, `describe.ts`. Same names for the same concepts.
   - Leave out what this app has no use for: Redis, SeaweedFS and the bucket, Maple and traces, references, scenarios, login, the seeded baseline database, Prisma and Vite+ codegen. One shared Postgres 18 per machine with one database per checkout, as upstream does it; a start creates the database when missing and runs `pnpm db:migrate`; `reset` drops it and migrates again.
   - This is our own code now, not a vendored copy: it obeys every lint and format rule of the app with no folder exemption (an unavoidable exception is one inline disable comment with its reason). Delete `dev/platform/`, `UPSTREAM.md`, the lint and format ignores for it, the relaxed `dev/tsconfig.json` settings, and the `alchemy`, `@alchemy.run/docker` and other dependencies only the platform needed. Do not name elternportal in any generated file.
2. Commands: `pnpm dev`, `stop`, `down`, `describe`, `migrate`, `reset`, `psql [args…]`, `run <command…>`, `proxy trust`, `proxy down`, `services down`. Upstream's behaviour where a command exists there.
3. The proxy is one per machine and must be shared with elternportal's checkouts on the same machine: same state folder `~/.local/state/dev-proxy`, same routes folder and route file format, same CA. Upstream's Compose project and container are called `elternportal-proxy`; a public template cannot carry that name. Use the neutral name `dev-proxy` for ours, and make `pnpm dev` use an already running proxy that serves the same routes folder instead of starting a second one on 443 (find it by its mount, reload through it). `proxy down` only removes a proxy this project name owns. If you find a cleaner way to share without changing elternportal, take it and say why; if sharing is impossible without changing elternportal, build the neutral-name version, and report exactly what elternportal would have to change.
4. Keep the two fixes we found, in whatever form the new code needs them: the proxy's host folders are created as the user before the container starts (Linux, non-root), and `pnpm dev` works when its stdout is a socket (started from an agent's shell tool). Check both rather than assume.
5. `dev/README.md`, the app's `README.md` and `AGENTS.md`: commands, the URL, `proxy trust` once per machine, port 443, Docker Compose v2.24 or newer as a prerequisite.

## Build, in this repo
6. Verify's `dev-stack` scenario proves the same four things as now through the new stack, over HTTPS with the proxy's CA trusted for its own requests only. It works where a proxy already runs (Tim's machine; check which proxy is running there before you start, and never stop or remove it, its routes, or any `elternportal-*`, `dev-services*`, `dev-proxy` container or volume you did not create) and where none runs (CI, Linux, non-root). It removes its own database and route at the end. If the shared Postgres was started by the run, remove it; otherwise leave it.
7. `scripts/verify/verify-run.ts`: delete the run's temp folder when the run passes, keep it on failure and print its path. (65 of them had piled up to 101 GB.)
8. Update `plans/template.md` and add `docs/decisions/0010-dev-on-compose.md`: what changed, why (upstream's numbers), and what it costs.

## Stop rule
Stop and report, without a workaround, if the Linux non-root path cannot be made to work, or if two generated apps (or one app and an elternportal checkout) cannot run side by side on one machine.

Proof: `pnpm install && pnpm lint && pnpm format:check && pnpm typecheck && pnpm verify` green, plus a Linux non-root run in an isolated container with its own dockerd if you can. Result in `plans/results/05c-dev-compose.md` in the usual sections, including a "Not verified" list. Small commits, do not push, then notify.
