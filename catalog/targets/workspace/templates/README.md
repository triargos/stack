# {{stack:projectName}}

An Effect 4 monorepo: an `HttpApi` server in `apps/`, one package per layer in `packages/`. `AGENTS.md` has the
packages and the rules for changing them.

## Start

You need Node 26.15.1 or later, pnpm, Docker with Compose v2.24 or newer, and port 443 free. There is no `.env` to write.

```sh
pnpm install
pnpm dev          # wait for `{{stack:projectName}} answers at https://…`; Ctrl-C stops the apps
pnpm dev:trust    # once per Mac: browsers trust the URL. Elsewhere, trust ~/.local/state/dev-proxy/root.crt
```

`pnpm dev:run` runs any command with the app's environment, on a started and migrated database:

```sh
pnpm dev:run pnpm test
pnpm dev:run docker compose exec postgres psql -U postgres
pnpm dev:run docker compose down    # stop PostgreSQL; delete .dev/postgres too for an empty database
```

`pnpm check` checks format, lint and types.

## How `pnpm dev` works

`dev/run.ts` starts PostgreSQL (`dev/compose.yaml`) and an HTTPS proxy, migrates, and runs the `dev` script of every package.

- Each checkout has its own database, and its own URL from its folder's name: `https://<app>.localhost`, or
  `https://<folder>.<app>.localhost` when the two differ. Two folders of the same name share a URL.
- The proxy (`dev/proxy.yaml`) serves every checkout on the machine, and finds them through Docker.
  `docker compose -p dev-proxy down` stops it.
- Settings come from the shell, or else from `apps/server/.env.example`; an empty one gets a made-up secret.
- To add an app, give it a `dev` script. To add a service, put it in `dev/compose.yaml` and its address in `dev/run.ts`.
- To remove a checkout, delete its folder: its PostgreSQL stops within a minute.

## Production

`pnpm build && pnpm start` serves the API and the web app from one process. It needs `APP_ENVIRONMENT=production`,
`DATABASE_URL`, and the settings in `apps/server/.env.example`. `pnpm db:migrate` migrates `DATABASE_URL`.
