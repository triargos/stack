import * as Catalog from "@stack-effect/author"
import { ContractLayer, ContractPackage } from "../contract/contract.ts"
import { DbLayer, DbPackage } from "../db/db.ts"
import { DomainLayer, DomainPackage } from "../domain/domain.ts"
import { Package } from "../package/package.ts"
import { copyTemplates } from "../../templates.ts"

export const ModulesPackage = Package.named("modules")

export const ModulesLayer = Catalog.module("modules-layer", {
  title: "Modules layer",
  description:
    "Per module: use cases (application/), views port (view/), Drizzle adapters (infrastructure/). Imports domain, contract and db.",
  visibility: "internal",
  on: [ModulesPackage],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(DomainLayer, { on: DomainPackage }),
    Catalog.requiresModule(ContractLayer, { on: ContractPackage }),
    Catalog.requiresModule(DbLayer, { on: DbPackage }),
  ],
  contributions: [
    copyTemplates("targets/modules"),
    Catalog.packageJson().export("./app-environment", "./src/app-environment/app-environment.ts"),
    Catalog.packageJson().workspace("@repo/domain"),
    Catalog.packageJson().workspace("@repo/contract"),
    Catalog.packageJson().workspace("@repo/db"),
    Catalog.packageJson().dependency("drizzle-orm", "1.0.0-rc.6"),
    Catalog.packageJson().dependency("effect", "4.2.2"),
  ],
})
