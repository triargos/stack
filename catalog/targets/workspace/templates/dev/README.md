# dev/

`pnpm dev` starts this checkout's stage: the machine's PostgreSQL 18 and HTTPS proxy in Docker Compose, this
checkout's database with its migrations, and the server and the web app in watch mode on the host. It needs Node, pnpm,
and Docker with Compose v2.24 or newer. There is no `.env`: a command that needs the app's environment runs under
`pnpm dev run`, which needs no running `pnpm dev`. The app's other settings have the values in `apps/server/.env.example`, unless the shell sets others.

```sh
pnpm dev                  # start; wait for `<app> answers at <url>`; Ctrl-C stops the app, the services keep running
pnpm dev stop             # stop the running `pnpm dev` from anywhere, as Ctrl-C does
pnpm dev down             # remove this checkout's database and route
pnpm dev describe         # this checkout's state and every command; works while stopped too
pnpm dev migrate          # apply the pending migrations to this checkout's database
pnpm dev reset            # replace this checkout's database with an empty one and migrate it
pnpm dev psql [args…]     # psql on this checkout's database (`pnpm dev psql -c '\dt'`)
pnpm dev run <command…>   # any command with the app's environment (`pnpm dev run pnpm test`)
pnpm dev proxy trust      # once per machine: trust the proxy's certificates (macOS keychain)
pnpm dev proxy down       # remove the HTTPS proxy that `pnpm dev` started
pnpm dev services down    # remove the machine's PostgreSQL and every checkout's database on it
```

`run` and `psql` pass everything after their name on as typed; `pnpm dev run -- --help` passes `--help` on.

## What runs where

- `services.yaml` runs one PostgreSQL 18 per machine, the Compose project `dev-postgres`, shared by every checkout of
  every app made from this template. Each checkout has its own database, named after the app, the checkout's folder
  and a hash of its path; switching branches keeps it. `pnpm dev` and `pnpm dev run` create it when it is missing and
  run `pnpm db:migrate` every time, so a pulled migration applies before the next command. Docker picks PostgreSQL's
  loopback port, and only this machine reaches it.
- `proxy.yaml` runs Caddy, the Compose project `dev-proxy`, on port 443. On Linux `proxy.linux.yaml` puts it on the
  host's network, as your user, to reach the app on loopback.
- The server runs on the host (`node --watch`) on a loopback port drawn at every start, behind the proxy. When there is
  an `apps/web`, Vite runs on another: the proxy sends `/api` to the server and every other path to Vite. Without one,
  the server gets everything.
- `.dev/` holds the running `pnpm dev`'s process id; git ignores it.

## HTTPS

The app answers at `https://<branch>.<app>.localhost`: `https://<app>.localhost` on `main`, and the checkout's folder
name in place of the branch when there is none.

One proxy serves every checkout on the machine. Its routes and certificate authority are in
`~/.local/state/dev-proxy/`, one route file per checkout, written at every start and removed by `pnpm dev down`.
`pnpm dev` uses any running proxy that serves that folder, whichever project started it, and starts `proxy.yaml`'s only
when none runs. Port 443 on `127.0.0.1` (on macOS also on `::1`) must be free for it, or held by such a proxy.

Node trusts the proxy through `NODE_EXTRA_CA_CERTS`, which is in the app's environment; curl takes
`--cacert "$NODE_EXTRA_CA_CERTS"` under `pnpm dev run`. Browsers need `pnpm dev proxy trust` once (macOS); elsewhere,
add `~/.local/state/dev-proxy/data/caddy/pki/authorities/local/root.crt` to the browser's trust store by hand.

## When something is off

- **"already runs in this checkout"**: one `pnpm dev` per checkout; stop the other one (`pnpm dev stop`).
- **Nothing answers after a reboot**: containers don't restart on their own; run `pnpm dev`.
- **The proxy fails with "port is already allocated"**: something else holds port 443
  (`docker ps --filter publish=443`, `lsof -nP -iTCP:443`).
- **The proxy exits with "mkdir /data/caddy: permission denied"** (Linux): its folders belong to root, made by Docker
  before `pnpm dev` made them itself; `sudo chown -R "$USER" ~/.local/state/dev-proxy`, then `pnpm dev`.
- **"… is routed by another checkout already"**: another clone on the same branch runs; stop it, or remove its file
  in the proxy's routes folder if that checkout is gone.
- **A 502 from the proxy**: the checkout's server is not running; run `pnpm dev`.
- **Removing a checkout**: run `pnpm dev down` first, or its database and route stay behind.
