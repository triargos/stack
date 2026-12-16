import * as Catalog from "@stack-effect/author"
import { ApplicationLayer, ApplicationPackage } from "../application/application.ts"
import { ContractLayer, ContractPackage } from "../contract/contract.ts"
import { DbLayer, DbPackage } from "../db/db.ts"
import { DomainLayer, DomainPackage } from "../domain/domain.ts"
import { copyTemplates } from "../../templates.ts"

export const Server = Catalog.target({
  kind: "server",
  title: "Server",
  description: "The Effect HttpApi server",
  // `server/` on the CLI uses placement; a dependency on `Server.named("")` uses defaultName. Both give apps/server.
  defaultName: "server",
  placement: { root: "apps", defaultDirectory: "server" },
  supportedRuntimes: ["node"],
  requiredModules: ["server-core"],
  contributions: [copyTemplates("targets/server")],
})

export const ServerCore = Catalog.module("server-core", {
  title: "Server core",
  description: "Wires the server to every layer package",
  visibility: "internal",
  on: [Server],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(DomainLayer, { on: DomainPackage }),
    Catalog.requiresModule(ApplicationLayer, { on: ApplicationPackage }),
    Catalog.requiresModule(ContractLayer, { on: ContractPackage }),
    Catalog.requiresModule(DbLayer, { on: DbPackage }),
  ],
  contributions: [
    Catalog.packageJson().workspace("@repo/domain"),
    Catalog.packageJson().workspace("@repo/application"),
    Catalog.packageJson().workspace("@repo/contract"),
    Catalog.packageJson().workspace("@repo/db"),
  ],
})
