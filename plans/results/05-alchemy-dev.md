# 05-alchemy-dev
Status: done. `pnpm verify` passes all 5 scenarios (91 checks). The new `dev-stack` scenario starts `pnpm dev` from nothing, runs the notes round trip and `pnpm dev run pnpm test`, and confirms that `pnpm dev down` leaves no container and no volume.
## What exists now
- `catalog/targets/workspace/templates/dev/` is part of the base workspace, not a block. It is the package `@repo/dev`, pinned exactly to `alchemy` and `@alchemy.run/docker` 2.0.0-beta.88 (elternportal's version) plus `effect` / `@effect/platform-node` 4.2.1. Files:
  - `stack.ts`: Alchemy stack `{{stack:projectName}}`, stage `local`, state in `.alchemy/`. Resources in order: Postgres, `Command.Exec` Migrations (`pnpm db:migrate`, `memo: false`), `HostPort`, `Command.Dev` Server (`node --watch src/main.ts`, with `DATABASE_URL` and `PORT`), and `App`, which polls `/health` and prints `<app> answers at <url>`.
  - `postgres.ts`: Postgres 18 (`postgres:18-alpine`, digest-pinned) in a Docker container with the `Data` volume, a `Random` password, port `127.0.0.1:` mapped to 5432 (Docker picks the host port), and a `pg_isready` healthcheck.
  - `container.ts`: wraps Alchemy's `Docker.Container` provider. It updates a container that is not running and waits up to 60 s for it to be healthy, so nothing reads the URL before Postgres is ready.
  - `host-port.ts`: the `Dev.HostPort` resource. It draws a free port in 20000–32767 and keeps it in state, so the URL stays stable across restarts.
  - `app.ts`: the `Dev.App` resource, which waits for `/health`.
  - `stage.ts`: the stage name, the state store and `stageOutput`, the stack's decoded output.
  - `cli.ts` (effect/cli) provides `pnpm dev`, `dev down`, `dev run <command…>`, `dev db psql [args…]` and `dev db reset`. The arguments after `run` and `db psql` pass through as typed.
- Workspace changes: the root script `"dev": "node dev/cli.ts"`; `dev` in `pnpm-workspace.yaml`; `.alchemy` in `.gitignore`; `dev/cli.ts` added to the existing `no-run-main` override in `vite.config.ts`; and four unstable APIs allowed in `tsconfig.base.json`, with a one-line reason.
- The app's `AGENTS.md` Commands section now covers the dev commands and gives `pnpm dev run pnpm test` for database tests. `README.md` is new, with five commands.
- Verify: `scripts/verify/dev-stack.ts` (`devStackRoundTrip`) and the `dev-stack` scenario. `Scenario.database` (`"verify" | "pnpm dev"`) gives the four existing scenarios the verify run's own Postgres on 54340-54349 and gives `dev-stack` none. `notesRoundTripAt` is extracted from `notesRoundTrip` and shared. `startCommand` takes an `onOutput` callback. `dev` was added to the packages that `typecheck` runs in.
## How to rerun the proof
`pnpm install && pnpm lint && pnpm format:check && pnpm typecheck && pnpm verify`. This needs Docker. It took about 95 s and ended with `PASS all 5 scenarios`.
- Negative run, reverted afterwards: with `pnpm dev down` replaced by `Effect.void`, the dev-stack check FAILed with "pnpm dev down left <container>, dev-stack-data-local-…".
- By hand in a generated example app (`/tmp/s4/app`):
  - `pnpm check` passed. POST and GET `/notes` worked.
  - `pnpm dev run printenv PORT` printed the stack's port. `run sh -c 'exit 3'` exited 3 with no trace.
  - `db psql -c` worked. `db reset` emptied the database and migrated it again.
  - `node --watch` restarted on an edit.
  - Ctrl-C exited 130 with no process left behind, and the container kept running.
  - After `docker stop` on the container, `pnpm dev` started it again on the same app port.
  - `pnpm dev down` removed all 7 resources, and `run` then said "run `pnpm dev` first".
  - A second git worktree of the app ran at the same time with its own container and its own port (26404 vs 31822).
## Decisions
- **Stage `local` in every worktree**: each worktree has its own `.alchemy/`, and Docker names carry Alchemy's random instance id, so stacks don't collide. Turned down: one stage name per worktree.
- **Docker picks the Postgres host port** (`127.0.0.1:` → 5432). The URL is rebuilt on every start. The app port comes from a `HostPort` resource kept in state, because the printed URL should stay stable.
- **Migrations run as an Alchemy `Command.Exec` on every start** (`memo: false`). The server's `DATABASE_URL` depends on the migration's hash, so the server starts after migration.
- **The container wrapper (`container.ts`)** fixes two upstream gaps: a stopped container is not restarted, and nothing waits for health. Turned down: a separate wait-for-Postgres command.
- **The CLI is effect/cli, not shell scripts.** `run`/`psql` arguments pass through by inserting `--`. A leading `--help` stays the CLI's own. `run` needs at least one argument.
- **Errors**: a failed child exits with the child's code and logs nothing (`Runtime.errorReported = false`). "Not started" and "command did not start" show a one-line `CliError.userMessage`.
- **`pnpm dev down` = `alchemy destroy --yes`**: this removes the container, the volume and the password. Run it only after stopping `pnpm dev`.
- **Lint exemptions** (one line each, in the configs): `dev/cli.ts` joins the existing `no-run-main` override because it is an entry point. `effect/cli`, `effect/process`, `effect/Stdio` and `@effect/platform-node-shared` are allowed unstable APIs because the CLI runs on them. No rule family is turned off.
- **Verify** detects leftovers from Docker labels (`alchemy::stack=<app>`, `alchemy::stage=local`). It stops `pnpm dev` with SIGINT, as Ctrl-C does, and fails if SIGKILL was needed. A finalizer runs `pnpm dev down` even when a step fails.
## Findings
- The effect-ddd skill is at `~/code/effect-ddd/skills/effect-ddd/SKILL.md`, not the path the brief gives under `~/.agents`.
- Alchemy beta.88's `Docker.Container` diff ignores a stopped container and does not wait for its healthcheck. Without the wrapper, `pnpm dev` after a reboot or `docker stop` would fail to migrate.
- Effect 4.2.1 `Command.run` writes `errorReported` onto any error that has a `userMessage` via `Object.assign`. If the class defines `errorReported` as a getter, that write throws, so the two must not be combined.
- `ChildProcess.kill` ends with `exitCode` failing for a signalled process, while `exitStatus` reports it. Verify uses `exitStatus`.
- `@repo/dev`'s dependency tree is about 85 packages (`pnpm ls --depth Infinity`), most of them Alchemy's.
- Alchemy's peer range is `effect ~4.2.0`. The app's effect 4.2.1 satisfies it, and no override was needed.
## Not verified
- Linux, and Docker setups other than Docker Desktop on macOS.
- `pnpm dev run pnpm db:generate` with a schema change (it was only run with no changes).
- `pnpm dev db psql` in an interactive TTY session (only `-c` was run, without a TTY).
- Behaviour when Docker is not running.

# Rework: dev platform
Status: partly. On macOS `pnpm verify` passes all 5 scenarios through the proxy that was already running. On Linux as a non-root user, which is how CI runs, the shared proxy fails, and per the stop rule I did not work around it (see Findings).
## What exists now
- `dev/platform/`: 14 files vendored from elternportal at `78d3b73` (#1474). `UPSTREAM.md` records the commit, the files taken, the 8 files left out and the one local edit.
- `dev/stack.ts` holds this app's facts:
  - Postgres comes from `PostgresDocker`, version 18, with the database named after the app. Then `Database`, `Migrate` (every start), `HostPort`, and `Route` at `<branch>.<app>.localhost`.
  - The server env has `DATABASE_URL`, `BASE_URL` and `NODE_EXTRA_CA_CERTS`. The `App` health check goes to `/health` over HTTPS.
  - The `psql` and `reset` commands are declared on `Database`.
- `dev/README.md`, `AGENTS.md` and `README.md` give the URL, say to run `proxy trust` once, and note that port 443 must be free or held by this proxy.
- Root `package.json`: `dev` is `node dev/platform/cli.ts`. alchemy and @alchemy.run/docker are pinned to beta.88, effect and platform-node to 4.2.1, pg to 8.23.0 and @types/pg to 8.23.1, all as root devDependencies, because the platform runs `<root>/node_modules/.bin/alchemy`. `dev/package.json` now only holds the typecheck scripts.
- Lint and format ignore `dev/platform/**`, in the app's `vite.config.ts` and in this repo's `.oxfmtrc.json`. `dev/tsconfig.json` builds the platform the way upstream does: `noUncheckedIndexedAccess` is off and Effect diagnostics are off. Lint still runs every Effect rule on `stack.ts`; a planted floating Effect was reported. `tsconfig.base.json` is back to its state before step 4.
- verify `dev-stack`:
  - It runs `git init` on a branch named after the run, plus an empty commit, so each run gets its own host.
  - It waits for the `https://` line.
  - It reads the CA path through `pnpm -s dev run printenv NODE_EXTRA_CA_CERTS` and sends the round trip through `NodeHttpClient.layerUndiciOptions({ connect: { ca } })`, for that check only.
## How to rerun the proof
- macOS with Docker: `pnpm install && pnpm lint && pnpm format:check && pnpm typecheck && pnpm verify` printed `PASS all 5 scenarios` in about 80 s. Afterwards the two elternportal route files were untouched and no dev-stack container was left.
- Linux, by hand. The setup was a privileged `ubuntu:24.04` container on Docker Desktop with `dockerd` inside, Node 26.12.1, pnpm 12.9.1, `libnss-myhostname`, and the repo at HEAD, run as user `runner` (uid 1001, in the `docker` group).
  - `pnpm verify` gave dev-stack FAIL: "dev-proxy is exited".
  - With `~/.local/state/dev-proxy/{routes,data,config}` created first as `runner`, it gave PASS all 5. That was an experiment and is not committed.
  - The container and its volume have been removed.
## Decisions
- **`78d3b73`, not `origin/main` (`937d726`, #1478)**: #1478 moves Postgres into a machine-wide services stack, and that stack file also starts SeaweedFS and Maple. `proxy.ts` is byte-identical in both commits, and the route file format is the same, so this is the same shared proxy. With elternportal's proxy already running, `pnpm dev` planned `[Caddy] noop`.
- **Commands use the platform's names**: `pnpm dev psql [args…]` and `pnpm dev reset` (they were `db psql` and `db reset`). `stop`, `describe`, `proxy trust` and `proxy down` are new.
  - `psql` runs `docker exec` in the container that publishes the database's host port (`docker ps --filter publish=<port>`).
  - `reset` is `restore(url, "template1")` followed by `pnpm db:migrate`. There is no baseline.
- **One local platform edit, to review**: `attached({ forward: true })` for the proxy's `alchemy deploy` (about 15 lines in `stage.ts` and `cli.ts`). I turned down having verify give `pnpm dev` a FIFO as stdout, because that would hide a bug that agents hit: in Pi's bash tool, stdout is a socket and a foreground `pnpm dev` exited 141.
- `BASE_URL` is in the env, because the platform's own `run` example prints it.
- Verify never runs `proxy down`. The proxy belongs to the machine, and it stays running after a run that started it.
- `UPSTREAM.md` names `triargos/elternportal` in every generated app, while the plan had dropped references to that private repo. Your call.
## Findings
- **Linux blocker, upstream in `proxy.ts`**: Docker creates the proxy's missing bind-mount folders as root. Caddy runs as the user (`user: uid:gid`, host network) and fails with "mkdir /data/caddy: permission denied". The fix is to create the three folders before the proxy deploy, in the platform. `stack.ts` cannot do it, short of a side effect at import time. elternportal's cloud sessions run as root, which is why it never showed there.
- **Alchemy beta.88 ends stdout and stderr when its CLI exits** (`exitingTeardown`). When stdout is a socket, that shuts the socket for every process sharing it, so `alchemy dev`, which starts next, died of EPIPE. The local edit fixes this inside `pnpm dev`. A `pnpm dev stop` that shares the socket with the exiting `alchemy dev` still loses its own output line.
- **`*.localhost` on Linux**: Node uses `getaddrinfo`. With `hosts: files dns`, glibc 2.39 returned ENOTFOUND even though the DNS server answered the name. It resolved once `myhostname` was in nsswitch (systemd's `libnss-myhostname`).
- Under our Effect rules the platform raises 88 diagnostics, and one type error under `noUncheckedIndexedAccess`.
## Not verified
- CI on GitHub's Ubuntu runner, including whether `*.localhost` resolves there.
- `pnpm dev proxy trust` (it would change Tim's keychain) and `pnpm dev proxy down` (Tim's proxy was running).
- macOS with no proxy running yet. Only the Linux container started a fresh proxy.
- Interactive `psql` with a TTY.
