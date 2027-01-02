# dev/

`run.ts` starts this checkout's PostgreSQL and the machine's HTTPS proxy, migrates, and becomes the command it is given,
with the app's environment. `pnpm dev` gives it the `dev` script of every package, so a new app or worker only needs a
`dev` script of its own. `pnpm dev:run` gives it yours:

```sh
pnpm dev:run pnpm test
pnpm dev:run docker compose exec postgres psql -U postgres
pnpm dev:run docker compose logs postgres
pnpm dev:run docker compose down         # stop PostgreSQL; its data stays in .dev/postgres
```

For an empty database, stop PostgreSQL and delete `.dev/postgres`.

- **Settings** come from the shell, or else from `apps/server/.env.example`. One that is empty there gets a made-up
  secret. The ports come from the checkout's path, so they never change and nothing is saved.
- **Another service** goes into `compose.yaml`, its address into `environment` in `run.ts`.
- **A deleted checkout** leaves nothing running: PostgreSQL stops within a minute of losing its folder, and its route
  goes with it. `docker container prune` removes the stopped container.
- **HTTPS**: one proxy per machine (`proxy.yaml`, port 443) serves every checkout. It reads the routes from the labels in
  each `compose.yaml`, for which it has access to Docker. `docker compose -p dev-proxy down` stops it. `pnpm dev:trust`
  makes a Mac's browsers trust it; elsewhere, add
  `~/.local/state/dev-proxy/root.crt` to the browser's trust store.
- **Two clones of one app in folders of the same name** share a URL. Rename one.
