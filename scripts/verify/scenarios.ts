import {
  claudeEditHookFormats,
  claudeStopHookRejects,
  commandSucceeds,
  copyFixture,
  install,
  integrityRejects,
  notesRoundTrip,
  rejects,
  serverAnswers,
  serverServesNotesPage,
  serverServesPages,
  typecheck,
  workspaceDependencies,
  type Violation,
} from "./checks.ts"
import { devServesNotesPage, devStackRoundTrip } from "./dev-stack.ts"
import { add, type Scenario } from "./scenario.ts"

const basePackages = [
  "packages/domain",
  "packages/modules",
  "packages/contract",
  "packages/db",
  "apps/server",
  "dev",
]

const layerDependencies = [
  workspaceDependencies("packages/domain", []),
  workspaceDependencies("packages/modules", ["@repo/domain", "@repo/contract", "@repo/db"]),
  workspaceDependencies("packages/contract", ["@repo/domain"]),
  workspaceDependencies("packages/db", []),
  workspaceDependencies("apps/server", ["@repo/domain", "@repo/modules", "@repo/contract", "@repo/db"]),
]

const floatingEffect = [
  'import { Effect } from "effect"',
  "",
  "export const program = Effect.gen(function* () {",
  '  Effect.log("lost")',
  "  yield* Effect.void",
  "})",
  "",
].join("\n")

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
    file: "apps/server/test/violation.ts",
    source: ['import { Effect } from "effect"', "", "export const run = Effect.runPromiseWith", ""].join(
      "\n",
    ),
    rules: ["boundaries(no-effect-run)"],
  },
  {
    script: "lint",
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
    file: "apps/server/src/infrastructure/violation.ts",
    source: 'export const load = () => fetch("https://example.com")\n',
    rules: ["effect(globalFetch)"],
  },
  {
    // The web app bundles the contract, so nothing in it may need Node.
    script: "typecheck",
    file: "packages/contract/src/violation.ts",
    source: 'import { readFileSync } from "node:fs"\n\nexport const read = () => readFileSync("a", "utf8")\n',
    rules: ["TS2591", "effect(nodeBuiltinImport)"],
  },
  {
    script: "typecheck",
    file: "apps/server/src/violation.ts",
    source: floatingEffect,
    rules: ["effect(floatingEffect)"],
  },
]

const migrate = commandSucceeds("pnpm", ["db:migrate"])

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
  serverAnswers("/api/health", { status: "ok" }),
  ...violations.map(rejects),
  integrityRejects({
    file: "apps/server/test/focused.test.ts",
    source:
      'import { expect, it } from "@effect/vitest"\n\nit.only("adds", () => {\n  expect(1 + 1).toBe(2)\n})\n',
    finding: "ai-guard/integrity-test-focused",
  }),
  claudeEditHookFormats({
    file: "apps/server/src/misformatted.ts",
    source: "export const   sum = (a: number, b: number) => a+b;\n",
    formatted: "export const sum = (a: number, b: number) => a + b\n",
  }),
  claudeStopHookRejects({
    file: "apps/server/src/violation.ts",
    source: floatingEffect,
    rule: "effecttsgo(floating-effect)",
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
  serverAnswers("/api/health", { status: "ok" }),
  notesRoundTrip,
]

const webPackages = [...basePackages, "apps/web"]

const build = commandSucceeds("pnpm", ["build"])

/** The documented `create`: the base app with the web block and no demo. */
const webApp = [
  ...layerDependencies,
  workspaceDependencies("apps/web", ["@repo/contract"]),
  install,
  commandSucceeds("pnpm", ["format"]),
  typecheck(webPackages),
  commandSucceeds("pnpm", ["check"]),
  commandSucceeds("pnpm", ["typecheck:tsc"]),
  commandSucceeds("pnpm", ["test"]),
  build,
  serverServesPages({ "/": "web", "/no/such/page": "Page not found" }),
]

const notesPageApp = [
  ...exampleApp,
  workspaceDependencies("apps/web", ["@repo/contract"]),
  typecheck(webPackages),
  build,
  serverServesNotesPage,
]

const misspelledConstraint: Violation = {
  script: "typecheck",
  file: "packages/db/src/violation.ts",
  source: [
    'import { Effect } from "effect"',
    'import { catchConstraints } from "./database-error.ts"',
    'import { Db } from "./db.ts"',
    'import { postTable } from "./post-table.ts"',
    "",
    "export const violation = Db.use((db) =>",
    '  db.insert(postTable).values({ slug: "a", authorId: 1 }).pipe(',
    "    catchConstraints({ post_slgu_key: () => Effect.void }),",
    "  ),",
    ")",
    "",
  ].join("\n"),
  // The misspelled name, and the handler Effect can no longer infer because of it.
  rules: ["TS2561", "TS377030"],
}

/** Two more tables in the example app, one with a foreign key to the other, and a migration that runs code. */
const typedDatabaseApp = [
  install,
  copyFixture("typed-database"),
  commandSucceeds("pnpm", ["db:generate"]),
  migrate,
  migrate,
  commandSucceeds("pnpm", ["format"]),
  commandSucceeds("pnpm", ["check"]),
  commandSucceeds("pnpm", ["test"]),
  rejects(misspelledConstraint),
]

export const scenarios: ReadonlyArray<Scenario> = [
  { name: "base", database: "verify", create: ["--target", "server/"], adds: [], checks: baseApp },
  {
    name: "add-again",
    database: "verify",
    create: ["--target", "server/"],
    adds: [["--target", "server/"]],
    checks: baseApp,
  },
  {
    name: "example",
    database: "verify",
    create: ["--target", "server/:example"],
    adds: [],
    checks: exampleApp,
  },
  {
    name: "add-example",
    database: "verify",
    create: ["--target", "server/"],
    adds: [],
    checks: [install, skillLinked, add(["--target", "server/:example"]), ...exampleApp],
  },
  {
    name: "typed-database",
    database: "verify",
    create: ["--target", "server/:example"],
    adds: [],
    checks: typedDatabaseApp,
  },
  {
    name: "dev-stack",
    database: "pnpm dev",
    create: ["--target", "server/:example"],
    adds: [],
    checks: [install, devStackRoundTrip],
  },
  { name: "web", database: "verify", create: ["--target", "web/"], adds: [], checks: webApp },
  {
    name: "notes-page",
    database: "verify",
    create: ["--target", "web/:notes-page"],
    adds: [],
    checks: notesPageApp,
  },
  {
    name: "add-notes-page",
    database: "verify",
    create: ["--target", "server/"],
    adds: [["--target", "web/"]],
    // Twice: once formatted, the block's edits are found and not made again.
    checks: [
      install,
      add(["--target", "web/:notes-page"]),
      commandSucceeds("pnpm", ["format"]),
      add(["--target", "web/:notes-page"]),
      ...notesPageApp,
    ],
  },
  {
    name: "dev-web",
    database: "pnpm dev",
    create: ["--target", "web/:notes-page"],
    adds: [],
    checks: [install, devServesNotesPage],
  },
]
