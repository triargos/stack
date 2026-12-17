# stack

A standalone [Stack Effect](https://stack-effect.lloydrichards.dev) catalog. `stack-effect create` with this catalog gives a pnpm monorepo with one package per layer and an Effect `HttpApi` server; `stack-effect add` adds blocks to it. The plan is `plans/template.md`, the catalog decisions are `docs/decisions/0008-catalog.md`.

## Use

The catalog is served from GitHub Pages at `https://triargos.github.io/stack/catalog.json` (`.github/workflows/pages.yml` publishes it on every push to `main`).

```sh
pnpm dlx stack-effect@0.30.0 create my-app --yes --package-manager pnpm --typescript 7 \
  --catalog stack=https://triargos.github.io/stack/catalog.json --target server/
cd my-app && pnpm install && pnpm check
export DATABASE_URL=postgres://user:password@127.0.0.1:5432/my_app   # any Postgres 18
pnpm db:migrate && pnpm test && pnpm start   # GET /health -> {"status":"ok"}
```

`--target server/:example` (or `stack-effect add --yes --target server/:example` in an existing app) adds the `example` block: one `Note` aggregate through every layer, with `POST /notes` and `GET /notes`, an in-memory test of the use case and a Drizzle test against `DATABASE_URL`. Copy it for the next aggregate. The block's server edits print imports with semicolons, so run `pnpm format` after it (stack-effect lists it as a skipped script).

## Database

The app has one `PgClient` (`@effect/sql-pg`), built by `Db.layer` in `packages/db/src/db.ts` from the redacted `DATABASE_URL`; Drizzle runs on it. The server provides `Db.layer` once, so the server cannot start without `DATABASE_URL`.

- `pnpm db:generate`: drizzle-kit writes a migration to `packages/db/drizzle/` from the `*-table.ts` files.
- `pnpm db:migrate`: applies the migrations in `packages/db/drizzle/` to `DATABASE_URL`.
- `pnpm test` needs `DATABASE_URL` once a package has a database test (the `example` block's `packages/db`).

Requests act for a `CurrentUser { userId, email, name }` (`packages/contract`), which `IdentityMiddleware` provides. In development the server wires `DevIdentity`, a fixed user; an identity block replaces that one line in `apps/server/src/main.ts`.

The app's `pnpm check` runs `lint` (oxlint with the vendored anti-slop rules and `tools/oxlint/boundaries`), `format:check` (oxfmt) and `typecheck` (`effect-tsgo tsrs -b` in every package): the fast checks, with no tests. `pnpm test` runs vitest in every package. `pnpm typecheck:tsc` is the plain `tsc -b` fallback; `pnpm integrity` fails a branch that weakens its own checks against `main`.

## Build and verify

Node 26, pnpm 12.9.1.

```sh
pnpm install
pnpm build     # writes dist/catalog.json; fails if any file contribution is not createOnly
pnpm verify    # builds, serves the catalog, runs every scenario, one PASS/FAIL/SKIP line per check
pnpm lint && pnpm format:check && pnpm typecheck
```

`pnpm verify` needs Docker: it starts one Postgres 18 container on a free port in 54340-54349, gives each scenario its own database, and removes the container at the end. It creates each app in a fresh temp directory and appends every command's output to `verify.log` there (it prints both paths). CI (`.github/workflows/ci.yml`) runs lint, format check, typecheck and verify on every push and pull request.

## Layout

```text
catalog/catalog.ts              the entry: registers every definition
catalog/templates.ts            copyTemplates / copyTemplate, always createOnly
catalog/targets/<name>/<name>.ts  a target or layer module definition
catalog/targets/<name>/templates/ the files it copies into its target
catalog/blocks/<block>/<block>.ts  a block: modules that add files and structured edits to targets
catalog/blocks/<block>/<layer>/templates/  the files a block copies into one layer package
catalog/targets/workspace/{gitignore,oxlintrc.json}  copied as dotfiles; outside templates/ so they do not act on this repo
scripts/build.ts                pnpm build
scripts/verify.ts               pnpm verify
scripts/verify/scenarios.ts     the scenarios, as data
scripts/verify/checks.ts        the checks scenarios use, among them `rejects`: a file that must fail one rule
scripts/verify/postgres.ts      the run's Postgres container
```

## Add a block

1. Write `catalog/blocks/<block>/<block>.ts` with a `Catalog.module` `on` the target it extends; copy its files with `copyTemplates("blocks/<block>/...")`. A block that reaches into the layer packages adds one internal module per package and requires them (`catalog/blocks/example/example.ts`). Edit existing files only with structured edits (`Catalog.mergeLayer`, `Catalog.typescript(...).callArgument`, `Catalog.packageJson()`). Never use `Catalog.copy` or `Catalog.file` directly: every file must be `createOnly`, or a later `add` overwrites hand edits (`pnpm build` refuses it).
2. Put its files in `catalog/blocks/<block>/templates/`, laid out as they land in the target.
3. Add the module to `definitions` in `catalog/catalog.ts`.
4. Add a scenario to `scripts/verify/scenarios.ts`: the `create` flags, the `add` flags (`["--target", "server/:<block>"]`), and the checks.
5. `pnpm verify`.
