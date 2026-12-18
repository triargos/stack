# dev/

`pnpm dev` starts this worktree's stage: Postgres 18 in Docker, the migrations, and the server in watch mode, behind
the machine's HTTPS proxy. It needs Node, pnpm and Docker. There is no `.env`: a command that needs the app's
environment runs under `pnpm dev run`.

```sh
pnpm dev                  # start; wait for `<app> answers at <url>`; Ctrl-C stops the server, Postgres keeps running
pnpm dev stop             # stop the running `pnpm dev` from anywhere, as Ctrl-C does
pnpm dev down             # remove the stage: its Postgres container and volume, its password, its route
pnpm dev run <command…>   # any command with the app's environment (`pnpm dev run pnpm test`)
pnpm dev psql [args…]     # psql on the app's database (`pnpm dev psql -c '\dt'`)
pnpm dev reset            # replace the app's database with an empty one and apply the migrations
pnpm dev describe         # the stage's state and every command; works while stopped too
pnpm dev proxy trust      # once per machine: trust the proxy's certificates (macOS keychain)
pnpm dev proxy down       # remove the machine's HTTPS proxy
```

`run` and `psql` pass everything after their name on as typed; `pnpm dev run -- --help` passes `--help` on.

`stack.ts` holds this app's facts: Postgres, the migrate command, the server, its route and its health check, and the
`psql` and `reset` commands. `platform/` is vendored and knows no app (`platform/UPSTREAM.md`).

## HTTPS

The app answers at `https://<branch>.<app>.localhost`: `https://<app>.localhost` on `main`, and the checkout's folder
name in place of the branch when there is none. The server still listens on a loopback port; nothing else names it.

One proxy serves every checkout on the machine that runs this platform: a Caddy container named `dev-proxy` on port
443, with its state, certificate authority and routes in `~/.local/state/dev-proxy/`. `pnpm dev` deploys it before
the stage and changes nothing when it already runs. Each stage owns one route file there, written at every start and
removed by `pnpm dev down`. Port 443 on `127.0.0.1` and `::1` must be free, or held by this proxy already. On Linux
the proxy shares the host's network.

Node trusts the proxy through `NODE_EXTRA_CA_CERTS`, which is in the app's environment; curl takes
`--cacert "$NODE_EXTRA_CA_CERTS"` under `pnpm dev run`. Browsers need `pnpm dev proxy trust` once (macOS); elsewhere,
add `~/.local/state/dev-proxy/data/caddy/pki/authorities/local/root.crt` to the browser's trust store by hand.

## When something is off

- **"already runs in this worktree"**: one `pnpm dev` per worktree; stop the other one (`pnpm dev stop`).
- **Nothing answers after a reboot**: containers don't restart on their own; run `pnpm dev`.
- **The proxy fails with "port is already allocated"**: something else holds port 443
  (`docker ps --filter publish=443`, `lsof -nP -iTCP:443`).
- **"… is routed by another checkout already"**: another clone on the same branch runs; stop it, or remove its file in
  `~/.local/state/dev-proxy/routes/` if that checkout is gone.
- **A 502 from the proxy**: the stage's server is not running; run `pnpm dev`.
- **Removing a worktree**: run `pnpm dev down` first, or its Postgres container, volume and route stay behind.
