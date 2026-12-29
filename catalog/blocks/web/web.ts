import * as Catalog from "@stack-effect/author"
import { ContractLayer, ContractPackage } from "../../targets/contract/contract.ts"
import { Server } from "../../targets/server/server.ts"
import { copyTemplates } from "../../templates.ts"

export const Web = Catalog.target({
  kind: "web",
  title: "Web",
  description: "The effect/ui web app, served by the server",
  // `web/` on the CLI uses placement; a dependency on `Web.named("")` uses defaultName. Both give apps/web.
  defaultName: "web",
  placement: { root: "apps", defaultDirectory: "web" },
  supportedRuntimes: ["node"],
  requiredModules: ["web-core"],
  contributions: [copyTemplates("blocks/web/web")],
})

const WebServer = Catalog.module("web-server", {
  title: "Web: server",
  description: "The server answers every path that is not the API's with the built web app",
  visibility: "internal",
  on: [Server],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/web/server"),
    Catalog.mergeLayer(Catalog.targetPath("src/main.ts"), {
      into: "Routes",
      from: "./web.ts",
      name: "WebLayer",
    }),
  ],
})

export const WebCore = Catalog.module("web-core", {
  title: "Web core",
  description: "Wires the web app to the contract and to the server",
  visibility: "internal",
  on: [Web],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(ContractLayer, { on: ContractPackage }),
    Catalog.requiresModule(WebServer, { on: Server.named("") }),
  ],
  contributions: [Catalog.packageJson().workspace("@repo/contract")],
})

export const webDefinitions = [Web, WebServer, WebCore]
