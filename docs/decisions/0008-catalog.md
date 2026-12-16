# 0008 catalog
Status: partly (base app and blocks work standalone; a dev stub cannot be replaced by a real provider, and base files need `createOnly`)
## Claim
A standalone Stack Effect catalog (official not loaded) can express our base app and its blocks, so that `init` and a sequence of `add` commands each leave a workspace that installs and type-checks.
## Result
Ran `spikes/catalog/scripts/verify.ts`. From an empty dir it builds the catalog in three variants, serves them on a free loopback port, then runs init/create/add/plan/schema with stdin closed. It checks files and runs `pnpm install` + `pnpm typecheck` after each step. Rerun: `cd spikes/catalog && pnpm install && pnpm verify` (about 20 s, 76 checks, all pass; log in `results/verify.log`).
- 1-2: `init --catalog pinned=<url>` alone gives packages/domain <- application <- db plus apps/server on all three. Install and typecheck pass. Nothing from official is needed: the catalog brings its own `workspace` target.
- 3: `add --target web/` creates apps/web depending on `@repo/domain`. No other existing file changes. Typecheck passes.
- 4: with the stub pinned in the base, `add server/:identity-authentik` fails: "Multiple providers selected for capability identity". Unpinned base: `init` fails as ambiguous, and so does every later `add` that names no provider. `create --target server/:identity-dev` works. A later `add identity-authentik` keeps the stub file and its layer and appends authentik. Adding better-auth after that appends it too (three providers merged). Both providers in one `add` are rejected.
- 5: better-auth pulls in `email` (file and layer). Holds both in an existing project and in a fresh `create`.
- 6: `mergeLayer`, `objectField` and `jsxSlot` edit existing server/web files. Running the same `add` twice changes nothing. Hand edits: if you remove the layer, `plan` reports `modify` and `add` re-appends it. If you remove the slot marker, `plan` reports `conflict` (`jsxSlotTargetNotFound`) and `add --yes` skips that file. If you change the field value, `plan` says `modify`, but `add` fails as a whole with "Conflicting value for features.audit" and writes nothing.
- 7: without `--trust`, the codegen script is listed as skipped. With `--trust` it runs, even though no file changed, and `pnpm install` runs too.
- 8: `add server/:workflows` creates apps/runner. The server gets a `runner-runner` workspace dependency and merges `WorkflowsClient`. Typecheck passes.
- 9: there is no remove or update command (`remove` is rejected). See Findings for catalog updates.
- 10: `schema` prints `{catalog, planInput}` with only our kinds. `plan --format raw|llm` reads a Selection on stdin and reports sources (name, url, digest, freshness) and a consent note. Every step ran from flags alone.
## Exact versions
node 26.12.1, pnpm 12.9.1, stack-effect 0.30.0, @stack-effect/author 0.15.0, typescript 7.0.2, @types/node 26.6.11. Generated app: effect 4.2.1. The catalog project uses effect and @effect/platform-node 4.2.0, because the author package pins its `effect` peer to exactly 4.2.0. The clone (90f31bc) is CLI 0.26.1 / author 0.11.0. The published API (`Catalog.define/module/copy`, `createOnly`) was read from the package `dist`.
## Findings
- Catalog URL must be `https:` or loopback `http:` (no `file:`). It is saved in `stack.effect.json`, so a local dev port becomes part of the project. Publish to a stable https URL. The spike needed a loopback port even though the brief allowed none.
- `stack.effect.json` stores no targets or modules. Every `add` re-resolves workspace -> `base-app` -> all base targets and re-plans their files.
- A `file` contribution that no module in the current add composes onto is overwritten as a whole. Hand edits are lost, and so is earlier block wiring (verified: an `add web/` dropped `<AuditPanel/>`). Mark every target and block file `createOnly: true`. The cost: catalog template updates never reach existing projects. `previousContents` / `conflictOnModify` is the only update path (not verified).
- `init` takes no `--target`. The base must hang off `workspace.requiredModules`, then a `base-app` module with `requiresTarget` / `requiresModule`.
- A target's `requiredModules` attach only when the target is selected on the CLI, not when a dependency pulls it in (`ensureTarget` in blueprintResolver; verified with a runner-core marker). Name those modules in the dependent module. A small upstream PR would fix this.
- Package names are derived and checked against existing `package.json` names (ownership). Only kinds `package*` get `@repo/<name>`. Apps get `<kind>-<defaultName>` (`server-server`). Write `{{stack:packageName}}` in `package.json`.
- Paths: `web/` on the CLI uses `placement.defaultDirectory`, while a dependency on `Web.named("")` uses `apps/<defaultName>`. Set both to the same value.
- Capabilities assume one choice per selection. Since nothing is persisted, a stub-plus-swap design does not fit. Options: (a) a single provider chosen at `create` and restated on later adds to that server, or (b) providers that are blocks without a shared capability, with the swap done by hand. A real fix (persisting the selection, or `remove`) is an upstream design change, not a small PR.
- `conflictsWith` is checked only inside one `add`, never against the repo.
- Import specifiers in TS edits are literal (tokens only inside `forEach`). Manifest deps can use a role's `packageName` token.
- With a custom catalog, `--yes` runs no Finalize at all, not even `pnpm install`. `--trust` runs everything, every time.
- `plan` takes a Selection and does no provider resolution, so the agent must list the pinned stub itself.
- The generated `pnpm-workspace.yaml` needs `minimumReleaseAgeExclude: effect@4.2.1` (pnpm 12). Stack Effect rewrites `packages:` to explicit dirs.
## Not verified
`previousContents`/`conflictOnModify` updates; https hosting and cache revalidation; interactive prompts; official+custom (`requires`) mode; Bun/Deno; `stack-effect catalog build`; `graph`; real (non-stub) Effect, Drizzle or auth code.
