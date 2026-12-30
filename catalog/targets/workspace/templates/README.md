# {{stack:projectName}}

An Effect 4 monorepo. It needs Node 26.15.1 or later, pnpm, git, and Docker with Compose v2.24 or newer.

```sh
pnpm install
pnpm dev                     # PostgreSQL in Docker Compose, migrations, the server and web app in watch mode; prints the app's HTTPS URL
pnpm dev proxy trust         # once per machine: browsers trust the URL (macOS)
pnpm dev run pnpm test       # the tests, on the dev database
pnpm dev psql                # psql on the dev database; `pnpm dev reset` empties and migrates it
pnpm dev down                # remove this checkout's database and route
pnpm check                   # format check, lint and typecheck
pnpm build && pnpm start     # production: one process serves the API and the built web app; needs APP_ENVIRONMENT=production, DATABASE_URL and the settings of `apps/server/.env.example`
```

The app answers at `https://<branch>.<app>.localhost` (`https://<app>.localhost` on `main`), through one HTTPS proxy
per machine on port 443: that port must be free, or held by this proxy already. `dev/README.md` has the details.

`AGENTS.md` describes the packages, the commands and the rules they follow.
