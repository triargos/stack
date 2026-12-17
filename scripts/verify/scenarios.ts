import {
  commandSucceeds,
  install,
  integrityRejects,
  notesRoundTrip,
  rejects,
  serverAnswers,
  typecheck,
  workspaceDependencies,
  type Violation,
} from "./checks.ts"
import { add, type Scenario } from "./scenario.ts"

const basePackages = [
  "packages/domain",
  "packages/modules",
  "packages/contract",
  "packages/db",
  "apps/server",
]

/** Each base package and the workspace packages it may import, from the plan's target table. */
const layerDependencies = [
  workspaceDependencies("packages/domain", []),
  workspaceDependencies("packages/modules", ["@repo/domain", "@repo/contract", "@repo/db"]),
  workspaceDependencies("packages/contract", ["@repo/domain"]),
  workspaceDependencies("packages/db", []),
  workspaceDependencies("apps/server", ["@repo/domain", "@repo/modules", "@repo/contract", "@repo/db"]),
]

/** One violation per rule family, so a family that stops loading fails verify. */
const violations: ReadonlyArray<Violation> = [
  {
    script: "lint",
    file: "apps/server/src/violation.ts",
    source: "export const isDate = (value: Date | string) => value instanceof Date\n",
    rules: ["anti-slop(no-instanceof)"],
  },
  {
    script: "lint",
    file: "apps/server/src/violation.ts",
    source: [
      'import { Effect } from "effect"',
      "",
      "export const program = Effect.gen(function* () {",
      "  yield* Effect.void",
      '  throw new Error("lost")',
      "})",
      "",
    ].join("\n"),
    rules: ["anti-slop-effect(throw-in-effect-gen)"],
  },
  {
    script: "lint",
    // No file may run an Effect: entrypoints use NodeRuntime.runMain, tests use it.effect.
    file: "apps/server/test/violation.ts",
    source: ['import { Effect } from "effect"', "", "export const run = Effect.runPromiseWith", ""].join(
      "\n",
    ),
    rules: ["boundaries(no-effect-run)"],
  },
  {
    script: "lint",
    // Only apps/*/src/main.ts starts the program.
    file: "apps/server/src/violation.ts",
    source: [
      'import { NodeRuntime } from "@effect/platform-node"',
      'import { Effect } from "effect"',
      "",
      "Effect.void.pipe(NodeRuntime.runMain)",
      "",
    ].join("\n"),
    rules: ["boundaries(no-run-main)"],
  },
  {
    script: "lint",
    // No file may read the environment: config goes through Effect's Config.
    file: "apps/server/src/config/violation.ts",
    source: 'export const port = process.env["PORT"]\n',
    rules: ["boundaries(no-process-env)"],
  },
  {
    script: "lint",
    file: "packages/domain/src/violation.ts",
    source: 'export type { SQL } from "drizzle-orm"\n',
    // drizzle-orm is a dependency of packages/db only, so ai-guard reports the import as well.
    rules: ["eslint(no-restricted-imports)", "ai-guard(no-undeclared-import)"],
  },
  {
    script: "typecheck",
    // No file may call fetch: adapters use Effect's HttpClient.
    file: "apps/server/src/infrastructure/violation.ts",
    source: 'export const load = () => fetch("https://example.com")\n',
    rules: ["effect(globalFetch)"],
  },
  {
    script: "typecheck",
    file: "apps/server/src/violation.ts",
    source: [
      'import { Effect } from "effect"',
      "",
      "export const program = Effect.gen(function* () {",
      '  Effect.log("lost")',
      "  yield* Effect.void",
      "})",
      "",
    ].join("\n"),
    rules: ["effect(floatingEffect)"],
  },
]

const migrate = commandSucceeds("pnpm", ["db:migrate"])

// `pnpm install` runs the root `prepare`, which links `.claude/skills` to the vendored `.agents/skills`.
const skillLinked = commandSucceeds("test", ["-f", ".claude/skills/effect-ddd/SKILL.md"])

const baseApp = [
  ...layerDependencies,
  install,
  skillLinked,
  typecheck(basePackages),
  commandSucceeds("pnpm", ["check"]),
  commandSucceeds("pnpm", ["test"]),
  commandSucceeds("pnpm", ["typecheck:tsc"]),
  migrate,
  serverAnswers("/health", { status: "ok" }),
  ...violations.map(rejects),
  integrityRejects({
    file: "apps/server/test/focused.test.ts",
    source:
      'import { expect, it } from "@effect/vitest"\n\nit.only("adds", () => {\n  expect(1 + 1).toBe(2)\n})\n',
    finding: "ai-guard/integrity-test-focused",
  }),
]

/**
 * The block's structured edits print imports with semicolons; the base's post-finalize `pnpm format`
 * fixes them, and without `--trust` stack-effect lists it for the user to run, as here.
 */
const exampleApp = [
  ...layerDependencies,
  install,
  skillLinked,
  commandSucceeds("pnpm", ["format"]),
  typecheck(basePackages),
  commandSucceeds("pnpm", ["check"]),
  commandSucceeds("pnpm", ["typecheck:tsc"]),
  migrate,
  // Twice: a second migrate finds nothing to apply.
  migrate,
  commandSucceeds("pnpm", ["test"]),
  serverAnswers("/health", { status: "ok" }),
  notesRoundTrip,
]

export const scenarios: ReadonlyArray<Scenario> = [
  { name: "base", create: ["--target", "server/"], adds: [], checks: baseApp },
  {
    // Every `add` re-plans the whole base (0008); with createOnly files the app must stay as it was.
    name: "add-again",
    create: ["--target", "server/"],
    adds: [["--target", "server/"]],
    checks: baseApp,
  },
  { name: "example", create: ["--target", "server/:example"], adds: [], checks: exampleApp },
  {
    // As a user would: install the base app (which links .claude/skills), then add the block to it.
    name: "add-example",
    create: ["--target", "server/"],
    adds: [],
    checks: [install, skillLinked, add(["--target", "server/:example"]), ...exampleApp],
  },
]
