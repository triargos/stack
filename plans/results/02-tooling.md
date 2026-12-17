# 02-tooling
Status: done (every created app passes `pnpm check`, and verify proves each rule family fires; GitHub Actions and Pages not run)
## What exists now
- Generated app root (`catalog/targets/workspace/templates/`): `package.json` scripts `check` (lint, format:check, typecheck, test), `typecheck` (`effect-tsgo tsrs -b` in every package), `typecheck:tsc` (`tsc -b`), `lint` (`oxlint --type-aware`), `format`, `format:check` (oxfmt), `test`, `integrity`, `prepare` (`effect-tsgo patch --typescript`), `start`. `tsconfig.base.json`: strict, `incremental`, `@effect/language-service` with every diagnostic at `error`. `.oxfmtrc.json`.
- `catalog/targets/workspace/{gitignore,oxlintrc.json}`: copied to `.gitignore` and `.oxlintrc.json` by `workspace.ts`. They sit outside `templates/` because there they would act on the catalog repo (its `pnpm lint` failed to load the plugins).
- `tools/oxlint/` (workspace package `@repo/oxlint`): `anti-slop/` vendored at k-mistele/anti-slop `82550e3` with `LICENSE` and `UPSTREAM.md`. `boundaries/index.ts` holds `no-effect-run` and `no-process-env`. `package.json` holds the plugin packages.
- Layer packages: `typecheck` + `typecheck:tsc`. Server: `test/health-controller.test.ts` (`HttpApiTest.groups(Api, ["health"])` in process, `@effect/vitest` 4.2.1, vitest 5.1.2), tsconfig includes `test`.
- Verify (`scripts/verify/`): each scenario runs `pnpm check` and `pnpm typecheck:tsc`. `rejects(violation)` writes one file, expects `pnpm lint`/`pnpm typecheck` to fail with exactly the listed rules, then removes the file. Seven violations: `anti-slop(no-instanceof)`, `anti-slop-effect(throw-in-effect-gen)`, `boundaries(no-effect-run)`, `boundaries(no-process-env)`, drizzle in domain, `effect(globalFetch)`, `effect(floatingEffect)`. `integrityRejects` commits the app as `main`, adds an `it.only` test, and expects `pnpm integrity` to exit 1 with `ai-guard/integrity-test-focused`.
- `.github/workflows/pages.yml`: on push to `main`, `pnpm build` and deploy `dist/` to Pages. README shows the real `create` command with `https://triargos.github.io/stack/catalog.json`.
## How to rerun the proof
`pnpm install && pnpm lint && pnpm format:check && pnpm typecheck && pnpm verify` (about 32 s; 2 scenarios, 39 checks, all PASS). Also passed from a fresh clone with `CI=true`. In a generated app, `pnpm check` takes about 2 s (cold or warm) and `pnpm lint` 0.6 s.
Negative run by hand (then reverted): `anti-slop/no-instanceof` set to `off` gave FAIL on its `rejects` check and SKIP on the rest.
## Decisions
- Pins: anti-slop's tested set. `oxlint`/`@oxlint/plugins` 1.96.0, `tsrs` 7.1.0-beta.tsrs8, `@effect/tsgo` 0.74.4 (supports TS 7.0.2 and oxlint 1.93–1.96), `typescript` 7.0.2, `oxfmt` 0.81.0, `@interfere/landmines` 0.1.0, `eslint-plugin-ai-guard` 1.4.8, `@typescript-eslint/parser` 8.73.0, `@enfect/oxlint` 0.10.1, `oxlint-plugin-effect` 0.32.4, `eslint` 10.15.0 (anti-slop's lockfile). Our code passed on them, so the spikes' `@effect/tsgo` 0.63.0 was not used.
- Plugin packages and `typescript@6.0.3` live in `tools/oxlint/package.json`. `@typescript-eslint/parser` refuses TS 7, so ai-guard's integrity parser finds TS 6 there; the root keeps TS 7. `tools/oxlint` therefore has no `typecheck:tsc`.
- The landmines `@oxlint/plugins` override (to 1.96.0) is copied from anti-slop's `package.json`.
- Rules: every rule the install-anti-slop skill recommends, at its severity. Fowler AST rules at `warn` as `docs/martinfowler.md` sets them, so they report but do not fail `check`. `lint` has no `--deny-warnings`.
- Turned off, each with a one-line reason in the config. tsgo: `apiStabilityLeak`, `missingPipeableSignature`; `nodeBuiltinImport` in `**/src/main.ts`; `processEnv*` in `**/src/config/**/*`; `globalFetch*` in `**/infrastructure/**/*`. oxlint: `enfect/effect-run-in-body` (`boundaries/no-effect-run` covers it); `unicorn/require-module-specifiers` in `packages/*/src/index.ts` (`export {}`); the test, entrypoint, config, db and JS overrides. `allowedUnstableApis`: http-api, http, platform-node, vitest.
- Boundaries, adapted to packages: drizzle uses built-in `no-restricted-imports`, off in `packages/db/**`. `process.env` and `Effect.run*` are the two custom rules; `Effect.run*` is allowed in `apps/*/src/main.ts` and tests. Raw `fetch` adds no lint rule, because the typecheck's `effect(globalFetch)` already reports it, off in `infrastructure/` (effect-ddd's adapter folder). anti-slop itself covers none of the four. Its `enfect/effect-run-in-body` bans only `Effect.runSync/runPromise/runFork`, while `no-effect-run` also catches aliases, `*Exit` and `runCallback`.
- Base code changed, not rules: a blank line between the contract's exports (`require-readable-spacing`).
- `prepare` patches `tsc` for the editor, as 0004 says, so `typecheck:tsc` runs the Effect-patched tsc. It is still a fallback that does not need tsrs.
- Pages: `upload-pages-artifact` v5.0.1 and `deploy-pages` v5.0.1, pinned by SHA. No `configure-pages`.
## Findings
- oxlint 1.96 finds the type-aware backend as `tsrs-lint` from the `tsrs` package, so neither `oxlint-tsgolint` nor rowcast's `tsrslint-path` is needed.
- `effect-tsgo` override `include` follows tsconfig `include` semantics. `**/infrastructure/**` matched nothing; `**/infrastructure/**/*` works.
- Listing the deprecated `preferSchemaOverJson` fails `effect-tsgo tsrs`, even at `off` (warning TS377158). It was removed.
- ai-guard integrity misses `it.effect.only` (@effect/vitest's form): it found nothing. It catches `it.only`.
- `process.env` is reported twice, by `boundaries/no-process-env` (lint) and `effect(processEnv)` (typecheck). Both are kept: the brief asks for the lint rule, which also catches destructuring and `globalThis.process`.
- A drizzle import in domain also trips `ai-guard(no-undeclared-import)`, because the base app does not install drizzle yet. The violation lists both rules.
- Verify was flaky once: EADDRINUSE on the server port. `freePort` probed `127.0.0.1` while the app listens on `::`. It now binds every address; a small time-of-check race remains.
- `effect-tsgo patch` renames the store file and copies the new one, so pnpm's shared store is not modified.
## Not verified
GitHub Actions runs of `ci.yml` and `pages.yml`; Pages serving the catalog and `create` from that URL (Pages is enabled after merge); the patched `tsc` in an editor; Linux and a cold pnpm store (ran on macOS with a warm store).
