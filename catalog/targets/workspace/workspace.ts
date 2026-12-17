import * as Catalog from "@stack-effect/author"
import { Server, ServerCore } from "../server/server.ts"
import { copyTemplate, copyTemplates } from "../../templates.ts"

/**
 * `init` and `create` always select the workspace, so the base app hangs off its required `base-app` module.
 * `.gitignore` and `.oxlintrc.json` sit beside this file, not in `templates/`: there they would act on the
 * catalog project itself.
 */
export const Workspace = Catalog.target({
  kind: "workspace",
  title: "Workspace",
  description: "pnpm workspace on Node 26 and TypeScript 7, with typecheck, lint, format and test",
  visibility: "internal",
  supportedRuntimes: ["node"],
  requiredModules: ["base-app"],
  contributions: [
    copyTemplates("targets/workspace"),
    copyTemplate("targets/workspace/gitignore", ".gitignore"),
    copyTemplate("targets/workspace/oxlintrc.json", ".oxlintrc.json"),
  ],
})

/** A pulled-in target does not attach its own required modules, so name `server-core` here. */
export const BaseApp = Catalog.module("base-app", {
  title: "Base app",
  description: "The server on the domain, application, contract and db packages",
  visibility: "internal",
  on: [Workspace],
  supportedRuntimes: ["node"],
  dependencies: [Catalog.requiresModule(ServerCore, { on: Server.named("") })],
  // Every add re-plans the base, so this runs (or, without --trust, is listed) after each one.
  scripts: [
    {
      label: "Format the workspace: structured edits write imports with semicolons",
      command: "pnpm format",
      phase: "post-finalize",
    },
  ],
})
