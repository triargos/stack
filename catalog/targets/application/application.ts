import * as Catalog from "@stack-effect/author"
import { DbLayer, DbPackage } from "../db/db.ts"
import { DomainLayer, DomainPackage } from "../domain/domain.ts"
import { Package } from "../package/package.ts"

export const ApplicationPackage = Package.named("application")

/** No files: a block adds a module's use cases, views and adapters, and the exports for them. */
export const ApplicationLayer = Catalog.module("application-layer", {
  title: "Application layer",
  description:
    "Per module: use cases (application/), views (view/), Drizzle adapters (infrastructure/). Imports domain and db.",
  visibility: "internal",
  on: [ApplicationPackage],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(DomainLayer, { on: DomainPackage }),
    Catalog.requiresModule(DbLayer, { on: DbPackage }),
  ],
  contributions: [
    Catalog.packageJson().workspace("@repo/domain"),
    Catalog.packageJson().workspace("@repo/db"),
  ],
})
