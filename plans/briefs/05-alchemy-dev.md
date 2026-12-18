# Step 4: Alchemy dev (branch `step-4-alchemy-dev`, result `plans/results/05-alchemy-dev.md`)

Read first: `plans/template.md`, `plans/results/03-drizzle-example.md`, `plans/results/04-vite-plus.md`, and how `~/code/elternportal` (branch `main`, read-only, never change it) runs development: its `dev/` folder with its README, the `dev` scripts in `package.json`, and PRs #1450, #1451, #1461, #1465 there (`gh pr view <n>`). Read Alchemy's docs and installed source for the pinned version; do not recall them.

## Goal
In a generated app, `pnpm dev` is the only thing an author runs: it starts Postgres, migrates, and runs the app, with no `.env` file and no prerequisite beyond node, pnpm, git and docker.

## Build, in the generated app (base, not a block)
1. An Alchemy stack in `dev/` (stage `local`, state in `.alchemy/`, git-ignored), pinned exactly; start from the Alchemy version elternportal runs. Resources: Postgres 18 as Alchemy's Docker container with a volume, on a free loopback port, with a generated password and a health check; the database is ready before anything uses its URL.
2. `pnpm dev`: deploy the stack, run `pnpm db:migrate`, then run the server in watch mode with the stack's values as its environment (`DATABASE_URL`, `PORT`), and print the URL the app answers at once `/health` answers. Two worktrees of one app get separate stacks and ports.
3. The smallest command set that covers a day's work; take elternportal's names where one exists: `pnpm dev`, `pnpm dev down` (removes the container and volume), `pnpm dev run <command…>` (a command with the stack's environment, for `pnpm test` and `pnpm db:generate`), `pnpm dev db psql`, `pnpm dev db reset`. Nothing else in this step: no snapshots, scenarios, Redis, S3, tracing, login helper or reference repositories.
4. The `dev/` code passes the app's `pnpm check` under the same rules as the rest; an exemption needs a one-line reason and goes in the result. `dev/` may read what Alchemy requires it to read.
5. `AGENTS.md` and README in the app: the dev commands, in a few lines. Tests that need the database say how to run them (`pnpm dev run pnpm test`).

## Build, in this repo
6. Verify: one new scenario on the example app: `pnpm dev` comes up from nothing, `POST /notes` then `GET /notes` works against it, `pnpm dev run pnpm test` passes, `pnpm dev down` leaves no container and no volume. The existing scenarios keep the verify run's own Postgres. No other new checks.

## Stop rule
If Alchemy cannot run a local Docker Postgres with only docker as a prerequisite, or its code cannot pass the app's lint without turning off whole rule families, stop and report. Do not fall back to a Compose file.
