# Upstream

- Source: https://github.com/k-mistele/anti-slop (Kyle Mistele's fork of https://github.com/dmmulroy/anti-slop)
- Commit: `82550e3682368fc31b4490c3891f6c6c8e07436c` (2026-12-11)
- Copied from: `skills/install-anti-slop/assets/anti-slop/` with `skills/install-anti-slop/scripts/install.mjs`, plus the repository `LICENSE`
- Configured in the `lint` block of `vite.config.ts` at the workspace root, run by Vite+ (`effect-tsgo vp lint`). The `integrity` script is `node tools/oxlint/anti-slop/integrity/run.ts`.
- Dependencies: `oxlint` and `@oxlint/plugins` 1.99.0 (`vite-plus` 1.12.0 bundles that `oxlint`; this commit tests 1.96.0), `@enfect/oxlint` 0.15.0 (this commit tests 0.10.1, which installs a second, older Effect) and `@effect/tsgo` 0.80.0 (this commit tests 0.74.4, which does not support Vite+'s `tsrs`); `@interfere/landmines` 0.1.0, `eslint-plugin-ai-guard` 1.4.8, `@typescript-eslint/parser` 8.73.0 and `oxlint-plugin-effect` 0.32.4 as this commit tests them; `eslint` 10.15.0 and `typescript` 6.0.3 from its lockfile. The plugin packages live in `tools/oxlint/package.json`, not the root: `@typescript-eslint/parser` 8.73.0 refuses TypeScript 7, so ai-guard's integrity check parses test files with the TypeScript 6 installed there, while the app type-checks with TypeScript 7 at the root.
- `pnpm-workspace.yaml` overrides `@interfere/landmines>@oxlint/plugins` to the same version as `oxlint`, as this commit's `package.json` does.

## Not copied

- `jev/`, `martinfowler/jev-plugin.ts`, `martinfowler/jev-rules.ts`: the Jev rules send code to a paid model service.
- `diff-rules/` except `git.ts`: the diff rules send the branch diff to a paid model service. `integrity/checks.ts` imports `diff-rules/git.ts`, which only runs `git`.
- `xstate/`: the app does not use XState.

## Local changes

- `integrity/checks.ts`, `isOxlintConfig`: also matches `vite.config.*`, where the lint config lives under Vite+, so `integrity` still reports a weakened rule, an added ignore pattern or a dropped JS plugin there. It reads the whole file, so an ignore pattern added to the `fmt` block is reported too.

Every other copied file matches the commit above.

## License

MIT, Copyright (c) 2026 Dillon Mulroy: `LICENSE` in this folder. `vendor/eslint-stylistic/` keeps its own `LICENSE` and `UPSTREAM.md`.
