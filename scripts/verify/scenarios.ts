import { install, serverAnswers, typecheck, workspaceDependencies } from "./checks.ts"
import type { Scenario } from "./scenario.ts"

const basePackages = [
  "packages/domain",
  "packages/application",
  "packages/contract",
  "packages/db",
  "apps/server",
]

/** Each base package and the workspace packages it may import, from the plan's target table. */
const layerDependencies = [
  workspaceDependencies("packages/domain", []),
  workspaceDependencies("packages/application", ["@repo/domain"]),
  workspaceDependencies("packages/contract", ["@repo/domain"]),
  workspaceDependencies("packages/db", ["@repo/domain", "@repo/application"]),
  workspaceDependencies("apps/server", ["@repo/domain", "@repo/application", "@repo/contract", "@repo/db"]),
]

export const scenarios: ReadonlyArray<Scenario> = [
  {
    name: "base",
    create: ["--target", "server/"],
    adds: [],
    checks: [
      ...layerDependencies,
      install,
      typecheck(basePackages),
      serverAnswers("/health", { status: "ok" }),
    ],
  },
]
