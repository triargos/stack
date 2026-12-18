# {{stack:projectName}}

An Effect 4 monorepo. It needs Node 26, pnpm, git and Docker.

```sh
pnpm install
pnpm dev                     # Postgres in Docker, migrations, the server in watch mode; prints the app's URL
pnpm dev run pnpm test       # the tests, on the dev database
pnpm dev db psql             # psql on the dev database; `pnpm dev db reset` empties and migrates it
pnpm dev down                # remove the Postgres container and its data
pnpm check                   # format check, lint and typecheck
```

`AGENTS.md` describes the packages, the commands and the rules they follow.
