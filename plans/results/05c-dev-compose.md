# 05c-dev-compose
Status: done. `pnpm verify` passes all 5 scenarios on macOS, through the proxy that was already running there. It also passes on Linux as a non-root user, in a container with its own dockerd, where the run starts the proxy and PostgreSQL itself.
## What exists now
- `catalog/targets/workspace/templates/dev/` (the app's `dev/` and `@repo/dev`). Every lint and format rule applies to it, with no inline disables.
  - `services.yaml` runs the Compose project `dev-postgres` (Postgres 18, digest-pinned). `proxy.yaml` runs `dev-proxy` (Caddy 2.10, digest-pinned, no `container_name`). `proxy.linux.yaml` and `Caddyfile` are byte-identical to elternportal's.
  - `cli.ts` holds the commands. `start.ts` has start and down. `compose.ts` brings the services up, finds or starts the proxy, and takes one machine lock. `database.ts` runs psql inside the container for exists, create, drop and the `psql` command, and runs `pnpm db:migrate`. `proxy.ts` finds the running proxy by its mount, builds the hostname and registers routes. `environment.ts`, `names.ts`, `stage.ts` (processes, pid files, `DevError`) and `describe.ts` hold the rest.
  - Generated root: `"dev": "node dev/cli.ts"`. Dropped the alchemy, @alchemy.run/docker, pg and @types/pg dependencies. `.dev` is git-ignored. `dev/cli.ts` joined the `no-run-main` override. `tsconfig.base.json` allows `effect/cli`, `effect/process`, `effect/Stdio`, `effect/FileSystem` and `@effect/platform-node-shared`.
- Removed: `dev/platform/`, `stack.ts`, `UPSTREAM.md`, the ignores in the app's `vite.config.ts` and in `.oxfmtrc.json`, and the relaxed `dev/tsconfig.json`.
- Verify:
  - `scripts/verify/dev-stack.ts`: the new check.
  - `verify-run.ts` and `verify.ts`: the temp folder is removed on pass and kept on failure, with its path printed.
  - `postgres.ts`: `rm --volumes`.
  - `scripts/verify-linux.sh`: new.
- Docs: `docs/decisions/0010-dev-on-compose.md`, `plans/template.md`, both READMEs, the app's `AGENTS.md` and `dev/README.md`.
## How to rerun the proof
- macOS with Docker: `pnpm install && pnpm lint && pnpm format:check && pnpm typecheck && pnpm verify`. Result: `PASS all 5 scenarios` (91 checks, about 3 min). Afterwards the temp folder was gone, as was the run's `dev-postgres`. Tim's `dev-proxy`, its 4 route files, and the `elternportal-*` and `dev-services-*` containers were untouched.
- Linux: `./scripts/verify-linux.sh` runs Ubuntu 24.04, privileged, with its own dockerd (vfs), Node 26.15.1 and Compose 2.40.3, as uid 1001 in group `docker`. It runs all static checks and verify on HEAD: `PASS all 5 scenarios`, with no proxy running beforehand. The proxy's folders were owned by `runner`.
- The temp-folder rule, checked in isolation: a passing layer removed the folder, and a failing one printed `kept <dir>` and left it.
- By hand, in throwaway apps under `/tmp/dc` (not committed):
  - All commands work: `run` passes exit code 3 through; `psql -c`; `reset` empties the database; `migrate`; `stop` exits 130 while Postgres keeps running; `describe`; `down`; `services down`.
  - Linux, with elternportal's own `proxy.yaml` started first, exactly as its `compose.ts` starts it: two apps used it side by side and no `dev-proxy` started. After one app's `down`, the other still answered.
  - macOS: two apps ran side by side on Tim's running proxy.
## Decisions
- **Postgres project `dev-postgres`, password in `~/.local/state/dev-postgres/`**. Turned down: `dev-services`, because elternportal keeps different keys in `~/.local/state/dev-services/secrets.json`, and sharing that file would break one side.
- **Database and route file name**: `<app>-<folder, at most 20 chars>-<fnv1a(path)>`, at most 63 characters.
- **No `pg`**: every admin statement runs through `docker compose exec postgres psql`. Compose gives `psql` a TTY by itself when stdout is a terminal.
- **Proxy discovery**: `docker ps --filter volume=<routes folder>` checks for `compose-routes/` (Compose proxies: ours and elternportal's) and for `routes/` (the Alchemy-era proxy still running on Tim's machine), each with its own Caddyfile path. Every container found gets the reload. Ours has no `container_name`, so it cannot clash with the old container named `dev-proxy`. Folders are created and the Caddyfile copied only when ours starts. Turned down: borrowing elternportal's project name through an env var.
- **`*.localhost` → 127.0.0.1** in the CLI's health check and in verify's client, as browsers and curl do. Plain Ubuntu's resolver gives ENOTFOUND.
- **`.dev/environment.json` is written before migrating**, so `run` and `down` still work after a failed migration. `down` with no file does nothing.
- **Verify** removes `dev-postgres` and `dev-proxy` only when neither ran before the run. The brief asked this only for Postgres; I applied the same to the proxy.
- One `DevError` carries every user-facing message. Images are pinned by index digest. `scripts/verify-linux.sh` is new.
## Findings
- **Sharing with elternportal works one way.** Ours uses theirs; theirs never looks for an existing proxy.
  - On macOS, elternportal's `pnpm dev` fails on port 443 while our `dev-proxy` runs.
  - On Linux both Caddys bind 443 (`SO_REUSEPORT`, seen running) and split connections. Ours reloads both, but their route changes reach only theirs.
  - What elternportal would change: in `compose.ts provision`, skip `up(proxy)` when `docker ps -q --filter volume=$PROXY_HOME/compose-routes` finds a container. In `proxy.ts reload`, exec in that container instead of `elternportal-proxy`. About 10 lines.
- Tim's machine still runs the Alchemy-era proxy (`routes/`). While it holds 443, elternportal main's Compose proxy cannot start. Our apps work with either.
- Node's `stdio: 'pipe'` gives the child a socket (checked), so verify starts `pnpm dev` with a socket as stdout. Nothing closes it any more.
- Verify's own Postgres leaked one anonymous volume per run (`docker rm` without `--volumes`). Fixed, and I removed the one my first run left.
- The template's server listens on `[::]`, all interfaces, in dev; elternportal binds 127.0.0.1. `main.ts` takes no host. This is for a later step.
- `~/.local/state/dev-postgres/secrets.json` stays on the machine after verify, like the proxy's CA.
## Not verified
- A GitHub Actions runner (x86_64, systemd-resolved).
- macOS with no proxy running yet: Docker Desktop publishing 443 for our `dev-proxy`, and `proxy down` there. Tim's proxy held 443.
- elternportal's real `pnpm dev` next to ours. Only its proxy files ran, by hand.
- `pnpm dev proxy trust` (it would change the keychain), interactive `psql` with a TTY, and a PostgreSQL major upgrade.
