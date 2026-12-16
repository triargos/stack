import * as Catalog from "@stack-effect/author"
import { Server, ServerCore } from "../server/server.ts"
import { copyTemplate } from "../../templates.ts"

const template = (file: string) => `targets/workspace/templates/${file}`

/** `init` and `create` always select the workspace, so the base app hangs off its required `base-app` module. */
export const Workspace = Catalog.target({
  kind: "workspace",
  title: "Workspace",
  description: "pnpm workspace on Node 26 and TypeScript 7",
  visibility: "internal",
  supportedRuntimes: ["node"],
  requiredModules: ["base-app"],
  contributions: [
    copyTemplate(template("package.json"), "package.json"),
    copyTemplate(template("pnpm-workspace.yaml"), "pnpm-workspace.yaml"),
    copyTemplate(template("tsconfig.base.json"), "tsconfig.base.json"),
    copyTemplate(template("_gitignore"), ".gitignore"),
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
})
