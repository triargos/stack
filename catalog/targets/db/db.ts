import * as Catalog from "@stack-effect/author"
import { ApplicationLayer, ApplicationPackage } from "../application/application.ts"
import { copyTemplates } from "../../templates.ts"
import { DomainLayer, DomainPackage } from "../domain/domain.ts"
import { Package } from "../package/package.ts"

export const DbPackage = Package.named("db")

export const DbLayer = Catalog.module("db-layer", {
  title: "Database layer",
  description:
    "Drizzle on the shared PgClient: the Db service, tables, repositories, views, migrations. Imports domain and application.",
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
    Catalog.packageJson().dependency("@effect/platform-node", "4.2.1"),
    Catalog.packageJson().dependency("@effect/sql-pg", "4.2.1"),
    Catalog.packageJson().dependency("drizzle-orm", "1.0.0-rc.6"),
    Catalog.packageJson().dependency("effect", "4.2.1"),
    Catalog.packageJson().devDependency("drizzle-kit", "1.0.0-rc.6"),
    Catalog.packageJson().script("generate", "drizzle-kit generate"),
    Catalog.packageJson().script("migrate", "node src/migrate.ts"),
  ],
})
