# 0010 dev-on-compose
Status: adopted. It reverses step 4's "Alchemy in the base, no Compose": `pnpm dev` now runs Docker Compose through a small Effect CLI.

## What changed
- The generated app's `pnpm dev` is `node dev/cli.ts`, built on `effect/cli` and `effect/process`. It has the commands `stop`, `down`, `describe`, `migrate`, `reset`, `psql`, `run`, `proxy trust|down` and `services down`.
- `services.yaml` (Compose project `dev-postgres`) runs one PostgreSQL 18 per machine. Each checkout gets its own database, which a start creates when it is missing before it runs `pnpm db:migrate`.
- `proxy.yaml`, `proxy.linux.yaml` and `Caddyfile` (project `dev-proxy`) run the machine's Caddy on port 443. Its state lives in `~/.local/state/dev-proxy` and its routes in `compose-routes/`. A running proxy that mounts that routes folder gets used instead, whichever project started it.
- The server runs on the host with `node --watch` on a loopback port drawn at every start. `pnpm dev` prints `<app> answers at https://<branch>.<app>.localhost` once `/api/health` answers over HTTPS.
- Removed: the vendored `dev/platform/` (1,253 lines), `dev/stack.ts` (139 lines) and `UPSTREAM.md`, the lint and format exemptions and the relaxed `dev/tsconfig.json`, and the `alchemy`, `@alchemy.run/docker`, `pg` and `@types/pg` dependencies.

## Why
- Upstream: elternportal, where the platform came from, made the same move in PR #1482 (`23725a4c4`). There, 2,208 lines of dev TypeScript managed three Alchemy stacks. Afterwards, 1,004 lines of TypeScript and Compose ran the same stage. An isolated cold start answered over HTTPS, and two instances ran side by side.
- Here: the old stack was 1,392 lines of TypeScript, which lint skipped, on Alchemy 2 beta, whose dependency tree was about 85 packages (05-alchemy-dev). It is now 987 lines of TypeScript plus 47 lines of Compose and Caddyfile, under every lint and format rule of the app, and needs no dependency beyond `effect` and `@effect/platform-node`.
- Two workarounds that only Alchemy needed are gone:
  - the container wrapper, because Alchemy neither restarted a stopped container nor waited for its health;
  - output forwarding, because Alchemy's CLI closed a shared stdout socket.
- PostgreSQL commands (`exists`, `create`, `drop`, `psql`) run inside the container through `docker compose exec`, so the host needs no database client.

## What it costs
- Docker Compose v2.24 or newer becomes a prerequisite (`!reset` in `proxy.linux.yaml`).
- There is no declared state and no diff. Each start runs its steps in order. `docker compose up --wait` and "create when missing" make that idempotent.
- One PostgreSQL serves every checkout of every app from this template, so they all share one major version. An upgrade means `pnpm dev services down`, which drops every checkout's database.
- Containers have no restart policy: after a reboot, run `pnpm dev`.
- Proxy sharing with elternportal works in one direction only.
  - Ours uses theirs.
  - Theirs looks for no running proxy and always starts its own `elternportal-proxy`:
    - on macOS that start fails on port 443 while ours runs;
    - on Linux both Caddys bind 443 (`SO_REUSEPORT`), and their route changes reach only their own Caddy.
  - The fix on their side is to skip `up` when `docker ps -q --filter volume=~/.local/state/dev-proxy/compose-routes` finds a proxy, and to reload through the container it found instead of the fixed name `elternportal-proxy`, as `dev/proxy.ts` does.
- Node resolves `*.localhost` through the system resolver. That works on macOS and with systemd-resolved, but not on a plain Ubuntu container. `pnpm dev` and verify therefore resolve the app's host to loopback themselves, as browsers and curl do. An app that calls its own `BASE_URL` from Node needs a resolver that knows `*.localhost`.
- On Linux the proxy listens on `127.0.0.1` only. Caddy refuses to start on `[::1]` where the host has no IPv6, and nothing needs it: where `*.localhost` also resolves to `::1`, Chromium, curl and Node are refused there and connect to `127.0.0.1`. Only a Node client with `autoSelectFamily: false` does not try the second address.

## Later: no saved settings
`dev/environment.ts` no longer saves a password or the settings of the last start. PostgreSQL's password is `postgres`, on a loopback port, and every command works out the port, the URL and the database again. So `pnpm dev run` works in a fresh checkout. Development secrets are a hash of their setting's name.

The proxy of the platform before Compose is no longer supported.
