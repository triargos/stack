# 04-vite-plus
Status: done. `pnpm verify` passes all 4 scenarios (88 checks). Real Claude Code and Pi sessions in a generated app formatted on edit and fixed the lint report they got at stop.
## What exists now
- `catalog/targets/workspace/templates/vite.config.ts`: holds `lint` and `fmt`, with no `run` block. Lint keeps step 2's rule set: every jsPlugin family, `boundaries`, `no-restricted-imports`, and the same overrides. It adds `extends: [presets.strict]` plus every rule from `@effect/tsgo/oxlint-presets` at `error`, `typeAware: true`, `typeCheck: false` and `denyWarnings: true`. fmt keeps the `.oxfmtrc.json` options. `.oxlintrc.json` and `.oxfmtrc.json` are gone.
- App `package.json` devDependencies: `vite-plus` 1.9.0 and `@effect/tsgo` 0.76.2. `oxlint`, `oxfmt` and the direct `tsrs` are gone. Scripts: `check` = `effect-tsgo vp check && pnpm typecheck`, `lint` = `effect-tsgo vp lint`, `format` = `vp fmt`, `format:check` = `vp fmt --check`. `typecheck`, `test` and `integrity` are unchanged.
- Hooks, native to each agent and running the package scripts, with no shared script: `.claude/settings.json` runs `pnpm --dir "$CLAUDE_PROJECT_DIR" -s format` on PostToolUse (`Edit|Write|MultiEdit`) and `pnpm … -s check >&2 || exit 2` on Stop. `.pi/extensions/lint.ts` runs `pnpm format <file>` after `edit`/`write` (and tells the model when the file changed) and `pnpm check` on `agent_before_settle` (continuing once). `.gitignore` ignores `.pi/*` but keeps `.pi/extensions/`. The `.claude/skills` link still comes from `prepare`, beside `settings.json`. `AGENTS.md` has a three-line Hooks section.
- Verify (`scripts/verify/checks.ts`): `claudeEditHookFormats` and `claudeStopHookRejects`, which run in the base and add-again scenarios. Both read the command from the app's `.claude/settings.json` and run it through `sh` with `CLAUDE_PROJECT_DIR`, as Claude Code does. `writeUntilClosed` is now shared by `rejects`, `integrityRejects` and the two new checks.
- Catalog `.oxfmtrc.json` ignores `catalog/**/tools/oxlint/anti-slop/**`. The deleted nested `.oxfmtrc.json` used to do that.
## How to rerun the proof
`pnpm install && pnpm lint && pnpm format:check && pnpm typecheck && pnpm verify`. This needs Docker; Postgres runs on 54340-54349. It took about 70 s and ended with `PASS all 4 scenarios`.
- Negative run, reverted afterwards: with `|| exit 2` dropped from the Stop hook, `Claude's Stop hook rejects …` FAILed (exit 1). (Before the hooks were reworked, equivalent negative runs against `lint.sh` also failed their checks.)
- By hand in a generated example app:
  - `pnpm check` takes 1.8 to 2.3 s, and a floating Effect appears once in its output.
  - `claude -p --model haiku`: PostToolUse formatted the written file, Stop returned the `anti-slop(no-instanceof)` report, and the agent fixed it so that `pnpm check` passed.
  - `pi -p --approve`: same result, with "Formatted …: read it again" and the `check` custom message.
  - The anti-slop integrity check (patched to read `vite.config.ts`) reported a rule turned off, two added ignore patterns and a removed jsPlugin in `vite.config.ts`.
## Decisions
- **Native hooks, no `lint.sh` (Tim's call after review)**: both agents run the package scripts. Claude formats the whole workspace after an edit (it would need `jq` or node to read the edited path) and stops on `pnpm check` (format, lint, typecheck), the same command `AGENTS.md` gives agents without hooks. Turned down: elternportal's `lint.sh` (bash, scoped to the branch's changed files) and a TypeScript `lint.ts` with an adapter per agent.
- **Loop guards**: Claude does not read `stop_hook_active`; Claude Code caps consecutive stop-hook continuations at 8 (reset on any tool call). Pi continues once per settle and then settles.
- **`vite.config.ts` lives in `templates/`**: plain oxlint and oxfmt read `vite.config.*` only under Vite+, so the catalog's own lint and format ignore it. I checked this with a `debugger` file under templates. Turned down: keeping it outside `templates/` like `gitignore`, which needs a renamed file and a tsc exclude.
- **No `run.tasks` / codegen task**: nothing is generated before lint. Drizzle migrations are committed SQL, and no TypeScript reads generated output.
- **Effect diagnostics are kept in both places**: the tsconfig still sets every diagnostic to `error`, and `pnpm typecheck` reports them. `pnpm check` stops at the lint failure, so it reports a line once. Turned down: elternportal's `diagnostics: false`. It would drop the typecheck rejections and the Effect errors in `tsc`.
- **Lint rules turned off**: `effecttsgo/process-env` and `process-env-in-effect` are off in lint, because `boundaries/no-process-env` reports the same line and column in the same command. An override turns off `prefer-effect-array` and `prefer-effect-record` for `vite.config.ts`, because the config runs outside Effect and the root package does not depend on `effect`.
- **anti-slop changed locally**: in `integrity/checks.ts`, `isOxlintConfig` also matches `vite.config.*`. Without this, `pnpm integrity` would no longer see a weakened lint config. The change is recorded in `UPSTREAM.md`. Turned down: leaving the vendored code untouched and losing that guard.
- **Verify keeps to two new checks**: the Stop-hook check uses a floating Effect, so it also proves the Effect lint rules run. I added no separate lint rejection for them.
- **Pins stay where the brief starts**: vite-plus 1.9.0 and @effect/tsgo 0.76.2, not 1.11.0 and 0.78.0. vite-plus 1.9.0 bundles oxlint 1.96.0 and oxfmt 0.81.0, the anti-slop set.
## Findings
- Vite+ (1.9.0 and 1.11.0) has no agent hooks: `vp hooks` and `vp staged` are git hooks, and `vp config` / `vp create --agent` only write instruction files.
- `pnpm check` on the whole workspace is about 2 s now. Vite+ does not cache lint results, so the Stop hook grows with the app; elternportal scopes it to the branch's changed files for that reason.
- Plain `vp lint` fails with "Unknown plugin: 'effecttsgo'". Every lint entry point must go through `effect-tsgo vp`.
- @effect/tsgo 0.76.2 ships patched tsrs `tsrs4`, `tsrs7` and `rc.2`, not `tsrs8`; 0.74.4 shipped `tsrs8` but not `tsrs7`. Without the direct `tsrs`, `effect-tsgo tsrs -b` picks the `7.1.0-beta.tsrs7` that vite-plus brings. Lint and typecheck now run one tsrs.
- The `effecttsgo` lint rules honour `// @effect-diagnostics-next-line …:off`, for example in `main.ts` (`node:http`).
- Removing the nested `templates/.oxfmtrc.json` made the catalog's `pnpm format` rewrite the vendored anti-slop. The catalog root ignore now prevents this.
- Integrity reads the whole `vite.config.ts`, so an added `fmt.ignorePatterns` entry is reported as "oxlint no longer checks".
- Pre-existing, not changed: the `boundaries/no-process-env` message says config files may read `process.env`, but the rule fires in `src/config/` too, because step 2 removed that exemption.
- Under GitHub Actions, Vite+'s oxlint still picks its own output format, so verify keeps passing `--format unix`.
## Not verified
- CI on GitHub (Linux, cold store) and Windows.
- A Claude Code web session.
- An interactive Pi `/trust` (the run used `--approve`).
- `vp check --fix` speed on a large changed set.
- The intermediate commits on their own: only the final tree ran verify.
