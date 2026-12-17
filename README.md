# stack

A standalone [Stack Effect](https://stack-effect.lloydrichards.dev) catalog. `stack-effect create` with this catalog gives a pnpm monorepo with one package per layer and an Effect `HttpApi` server; `stack-effect add` adds blocks to it. The plan is `plans/template.md`, the catalog decisions are `docs/decisions/0008-catalog.md`.

## Use

The catalog is served from GitHub Pages at `https://triargos.github.io/stack/catalog.json` (`.github/workflows/pages.yml` publishes it on every push to `main`).

```sh
pnpm dlx stack-effect@0.30.0 create my-app --yes --package-manager pnpm --typescript 7 \
  --catalog stack=https://triargos.github.io/stack/catalog.json --target server/
cd my-app && pnpm install && pnpm check && pnpm test && pnpm start   # GET /health -> {"status":"ok"}
```

The app's `pnpm check` runs `lint` (oxlint with the vendored anti-slop rules and `tools/oxlint/boundaries`), `format:check` (oxfmt) and `typecheck` (`effect-tsgo tsrs -b` in every package): the fast checks, with no tests. `pnpm test` runs vitest in every package. `pnpm typecheck:tsc` is the plain `tsc -b` fallback; `pnpm integrity` fails a branch that weakens its own checks against `main`.

## Build and verify

Node 26, pnpm 12.9.1.

```sh
pnpm install
pnpm build     # writes dist/catalog.json; fails if any file contribution is not createOnly
pnpm verify    # builds, serves the catalog, runs every scenario, one PASS/FAIL/SKIP line per check
pnpm lint && pnpm format:check && pnpm typecheck
```

`pnpm verify` creates each app in a fresh temp directory and appends every command's output to `verify.log` there (it prints both paths). CI (`.github/workflows/ci.yml`) runs lint, format check, typecheck and verify on every push and pull request.

## Layout

```text
catalog/catalog.ts              the entry: registers every definition
catalog/templates.ts            copyTemplates / copyTemplate, always createOnly
catalog/targets/<name>/<name>.ts  a target or layer module definition
catalog/targets/<name>/templates/ the files it copies into its target
catalog/targets/workspace/{gitignore,oxlintrc.json}  copied as dotfiles; outside templates/ so they do not act on this repo
scripts/build.ts                pnpm build
scripts/verify.ts               pnpm verify
scripts/verify/scenarios.ts     the scenarios, as data
scripts/verify/checks.ts        the checks scenarios use, among them `rejects`: a file that must fail one rule
```

## Add a block

1. Write `catalog/blocks/<block>/<block>.ts` with one `Catalog.module`, `on` the target it extends, and copy its files with `copyTemplates("blocks/<block>")`. Never use `Catalog.copy` or `Catalog.file` directly: every file must be `createOnly`, or a later `add` overwrites hand edits (`pnpm build` refuses it).
2. Put its files in `catalog/blocks/<block>/templates/`, laid out as they land in the target.
3. Add the module to `definitions` in `catalog/catalog.ts`.
4. Add a scenario to `scripts/verify/scenarios.ts`: the `create` flags, the `add` flags (`["--target", "server/:<block>"]`), and the checks.
5. `pnpm verify`.
