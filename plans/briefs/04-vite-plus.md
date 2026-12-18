# Vite+ and agent hooks (branch `vite-plus`, stacked on `step-3-drizzle-example`; result `plans/results/04-vite-plus.md`)

Read first: `plans/results/02-tooling.md`, `plans/results/03-drizzle-example.md`, and how `~/code/elternportal` (branch `main`, read-only, do not change it) does it: `vite.config.ts`, `package.json` scripts, `tooling/agent/lint.sh`, `.claude/settings.json`, `.pi/extensions/lint.ts`, and its PR #1464 (`gh pr view 1464` in that repo). Read Vite+'s docs for the installed version; do not recall them.

## Goal
Every generated app lints and formats through Vite+ (`vp`), with the Effect diagnostics as lint rules, and Claude Code and Pi sessions in it format on edit and lint before they stop. Same rules as today, one config file.

## Build, in the generated app
1. Vite+ (`vite-plus`, pinned exactly; start from elternportal's 1.9.0 and `@effect/tsgo` 0.76.2) replaces standalone oxlint and oxfmt. One root `vite.config.ts` holds `lint`, `fmt` and `run.tasks`; `.oxlintrc.json` and `.oxfmtrc.json` go away.
2. The rule set does not change: vendored anti-slop (same families as step 2), `tools/oxlint/boundaries`, the import restrictions, every rule an error, no warnings, the same few exemptions with their reasons. Add the Effect language-service rules through `@effect/tsgo/oxlint-presets` as elternportal does, all at error; where one duplicates a diagnostic the typecheck already reports, keep both unless they report the same line twice in one command.
3. Scripts: `pnpm check` (format check, lint, typecheck: still fast, still no tests), `pnpm lint`, `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm integrity`. `drizzle-kit generate` is codegen only if the app needs it before a check; if nothing needs generating before lint, add no codegen task.
4. Agent hooks, as elternportal: `tooling/agent/lint.sh` (`format <file>`, `changed`, `claude after-edit`, `claude stop`), `.claude/settings.json` (PostToolUse and Stop only; no SessionStart), `.pi/extensions/lint.ts`. The `.claude/skills` link from step 3 must keep working beside `.claude/settings.json`.
5. `AGENTS.md`: the hooks in three lines (what runs when, that Pi needs the project trusted), and `pnpm check` for agents without hooks.
6. No git pre-commit hook.

## Build, in this repo
7. Verify adapts to `vp`'s output and still proves what it proved (each scenario's `pnpm check`, the rejections, integrity). Add two checks, no more: `lint.sh format` reformats a misformatted file and prints `formatted`; `lint.sh changed` exits 1 with a report when a changed file breaks a rule.
8. The catalog project itself may stay on plain oxlint and oxfmt.

## Stop rule
If the vendored anti-slop rules or the boundary rules cannot load under Vite+'s linter, stop and report which and why. Do not drop rule families, and do not keep two linters in the generated app to get green.
