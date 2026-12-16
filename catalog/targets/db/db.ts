import * as Catalog from "@stack-effect/author"
import { ApplicationLayer, ApplicationPackage } from "../application/application.ts"
import { copyTemplates } from "../../templates.ts"
import { DomainLayer, DomainPackage } from "../domain/domain.ts"
import { Package } from "../package/package.ts"

export const DbPackage = Package.named("db")

export const DbLayer = Catalog.module("db-layer", {
  title: "Database layer",
  description: "Schema, repositories, views, migrations. Imports domain and application.",
  visibility: "internal",
  on: [DbPackage],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(DomainLayer, { on: DomainPackage }),
    Catalog.requiresModule(ApplicationLayer, { on: ApplicationPackage }),
  ],
  contributions: [
    copyTemplates("targets/db"),
    Catalog.packageJson().workspace("@repo/domain"),
    Catalog.packageJson().workspace("@repo/application"),
  ],
})
