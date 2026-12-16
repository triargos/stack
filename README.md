# stack

A standalone [Stack Effect](https://stack-effect.lloydrichards.dev) catalog. `stack-effect create` with this catalog gives a pnpm monorepo with one package per layer and an Effect `HttpApi` server; `stack-effect add` adds blocks to it. The plan is `plans/template.md`, the catalog decisions are `docs/decisions/0008-catalog.md`.

## Use

The catalog is not hosted yet. `pnpm verify` serves it on a loopback port; until it has an https URL, an app created from it records that port in `stack.effect.json`.

```sh
stack-effect create my-app --yes --package-manager pnpm --typescript 7 --catalog stack=<url>/catalog.json --target server/
cd my-app && pnpm install && pnpm typecheck && pnpm start   # GET /health -> {"status":"ok"}
```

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
scripts/build.ts                pnpm build
scripts/verify.ts               pnpm verify
scripts/verify/scenarios.ts     the scenarios, as data
scripts/verify/checks.ts        the checks scenarios use
```

## Add a block

1. Write `catalog/blocks/<block>/<block>.ts` with one `Catalog.module`, `on` the target it extends, and copy its files with `copyTemplates("blocks/<block>")`. Never use `Catalog.copy` or `Catalog.file` directly: every file must be `createOnly`, or a later `add` overwrites hand edits (`pnpm build` refuses it).
2. Put its files in `catalog/blocks/<block>/templates/`, laid out as they land in the target.
3. Add the module to `definitions` in `catalog/catalog.ts`.
4. Add a scenario to `scripts/verify/scenarios.ts`: the `create` flags, the `add` flags (`["--target", "server/:<block>"]`), and the checks.
5. `pnpm verify`.
