# 0004 typecheck-speed
Status: passed (tsrs typechecks the sample in 0.27s, about 1.7x faster than tsc; all 5 boundaries fail lint; 2 need a custom rule)
## Claim
`effect-tsgo tsrs` typechecks an Effect 4 project of the template's shape fast enough for an agent loop, and oxlint with `@maschwenk/tsrslint` can enforce the template's import boundaries.
## Result
Sample: `scripts/generate.ts` builds 46 files: 5 modules (`src/<module>/{domain,application,infrastructure,http,view}`), 10 HttpApi endpoints, `Schema.Class` domain types with branded ids and tagged errors, 5 Drizzle tables on `drizzle-orm/effect-postgres` with queries, 5 `effect/ui` components with a `Command.Service` calling the HttpApi client. `SCALE=5` builds 206 files. `pnpm check` passes on the sample, with sync-engine's anti-slop rules on.
Machine: Apple M3 Max, 14 cores, 36 GB, macOS 27.0.1, Node 26.12.1. Five runs each, median (range). Rerun: `pnpm bench` (`SCALE=5 pnpm bench`).

| 46 files / 206 files | tsrs -b | tsc -b (plain 7.0.2) | effect-tsgo tsc -b |
|---|---|---|---|
| cold | 0.27s (0.27–0.28) / 0.52s (0.52–0.53) | 0.45s (0.44–0.46) / 1.17s (1.16–1.17) | 0.57s / 1.30s |
| no change | 0.17s / 0.17s | 0.06s / 0.07s | 0.18s / 0.18s |
| domain file changed | 0.31s (0.29–0.32) / 0.54s (0.54–0.60) | 0.58s (0.58–0.86) / 1.36s (1.35–2.40) | 0.69s / 1.46s |
| leaf file changed | 0.28s (0.27–0.28) / 0.44s (0.44–0.45) | 0.45s / 1.14s | 0.57s / 1.27s |

Full `check` (lint + format:check + typecheck), 46 / 206 files: 0.75s / 1.22s with a cold typecheck, 0.65s / 0.87s warm. The parts: lint (`oxlint --type-aware`) 0.38s / 0.59s, `oxfmt --check` 0.07s.
Seeded errors (`pnpm seeded-errors`): tsrs output is byte-identical to the Effect-patched tsc on all four: wrong argument type in a handler (TS2345), string into a Drizzle integer column (TS2769), `Database` layer not provided to the server (TS2684 + `effect(missingEffectContext)` TS377004), floating Effect in `Effect.gen` (`effect(floatingEffect)` TS377001). Plain tsc reports the same TS errors but none of the `effect(...)` diagnostics.
Boundaries (`pnpm lint-boundaries`): 23 probe files, one lint run, all as expected (errors where banned, clean where allowed). Output is in `spikes/typecheck-speed/results-lint-boundaries.txt`.
- (a) domain → infrastructure: built-in `no-restricted-imports` with `regex: "(^|/)infrastructure/"` in an override for `src/*/domain/**`. Catches value imports, `import type`, `export … from` and dynamic `import()`.
- (b) `drizzle-orm` outside infrastructure: built-in `no-restricted-imports` with `group: ["drizzle-orm", "drizzle-orm/*"]`, turned off for `src/**/infrastructure/**`.
- (c) `process.env` outside `src/config/`: custom rule `boundaries/no-process-env`. Built-in `node/no-process-env` misses `const { env } = process`.
- (d) `Effect.run*` outside `src/*-main.ts` and tests: custom rule `boundaries/no-effect-run`. Built-in `no-restricted-properties` matches only the name `Effect` and misses `import { Effect as Fx }` and `import * as Fx from "effect/Effect"`.
- (e) raw `fetch` outside infrastructure: built-in `no-restricted-globals` with `checkGlobalObject: true` (catches `globalThis.fetch` too).
## Exact versions
`effect@4.2.1`, `@effect/platform-node@4.2.1`, `@effect/sql-pg@4.2.1`, `drizzle-orm@1.0.0-rc.6`, `drizzle-kit@1.0.0-rc.6`, `typescript@7.0.2`, `@effect/tsgo@0.63.0` (bundles tsrs `0.20.1-ts7.1.0-beta`), `@maschwenk/tsrslint@0.1.6`, `oxlint@1.90.0`, `@oxlint/plugins@1.90.0`, `oxfmt@0.75.0`, `@types/node@26.6.3`; Node 26.12.1, pnpm 12.9.1.
## Findings
- Add `"incremental": true` to the tsconfig. Without it, `-b` on a `noEmit` project is never up to date ("output file src/client-main.js does not exist"), so every run is a full check. sync-engine's `tsconfig.base.json` lacks it.
- Incremental gives only the "no change" shortcut. After any edit, even a body-only edit in a leaf view, tsc rechecks the whole program (Check time 0.93s, same as cold, at 206 files). Agent loop cost is the cold time. I did not investigate the cause.
- The `effect-tsgo` Node wrapper adds about 0.1s per run (no-change: 0.17s vs 0.06s for the tsc binary). It matters only on the no-change path.
- tsrs follows TypeScript 7.1.0-beta, not the pinned 7.0.2. It agreed on every seeded error here. Keep `typecheck:tsc` (`tsc -b`) as a fallback script.
- Keep `prepare: effect-tsgo patch --typescript` only for the editor. It makes `node_modules/.bin/tsc` Effect-patched, so "plain tsc" disappears. `check` calls `effect-tsgo tsrs`, which needs no patch.
- oxlint `overrides` replace a rule's options; they don't merge them. The domain override has to repeat the drizzle pattern. Without it, `drizzle-orm` imports in domain/ pass (checked). Keep all `no-restricted-imports` patterns in one place in the config.
- Boundary rules: (a), (b), (e) as built-ins in `.oxlintrc.json`; (c), (d) from `tools/oxlint/boundaries/index.ts` (about 100 lines, `jsPlugins`). Where a rule applies is set by `overrides` globs, not inside the rules. The rules keep lint time at 0.38s.
- Entrypoints are `src/*-main.ts`; config is `src/config/`. The globs depend on these names.
- Effect 4 / Drizzle rc gotchas met while writing the sample: none blocking. `drizzle-orm/effect-postgres` `makeWithDefaults()` needs only `PgClient`, and its queries are `Effect`s.
## Not verified
- Linux / CI machine timings, and machines slower than an M3 Max.
- A real app's type load (rowcast, `effect/ui/kit`, routing, tests with vitest). The sample has no tests and no rowcast.
- Editor/LSP latency with the patched tsgo.
- Newer `@effect/tsgo` (0.74.x / 0.76.0 are published). I kept sync-engine's 0.63.0.
- Why incremental rechecks everything after a one-file edit.
- Lint gaps beyond the probes: `require()`, re-exported `fetch` wrappers, `process.env` via other aliases (`const p = process; p.env`).
