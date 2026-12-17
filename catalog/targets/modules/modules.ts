import * as Catalog from "@stack-effect/author"
import { ContractLayer, ContractPackage } from "../contract/contract.ts"
import { DbLayer, DbPackage } from "../db/db.ts"
import { DomainLayer, DomainPackage } from "../domain/domain.ts"
import { Package } from "../package/package.ts"

export const ModulesPackage = Package.named("modules")

/** No files: a block adds a module's use cases, views and adapters, and the exports for them. */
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
    Catalog.packageJson().workspace("@repo/domain"),
    Catalog.packageJson().workspace("@repo/contract"),
    Catalog.packageJson().workspace("@repo/db"),
  ],
})
