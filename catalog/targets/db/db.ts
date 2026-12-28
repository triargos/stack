import * as Catalog from "@stack-effect/author"
import { copyTemplates } from "../../templates.ts"
import { Package } from "../package/package.ts"

export const DbPackage = Package.named("db")

export const DbLayer = Catalog.module("db-layer", {
  title: "Database layer",
  description:
    "Drizzle on the shared PgClient: the Db service with typed errors, tables, migrations. Imports nothing.",
  visibility: "internal",
  on: [DbPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("targets/db"),
    Catalog.packageJson().export("./db", "./src/db.ts"),
    Catalog.packageJson().export("./database-error", "./src/database-error.ts"),
    Catalog.packageJson().dependency("@effect/platform-node", "4.2.2"),
    Catalog.packageJson().dependency("@effect/sql-pg", "4.2.2"),
    Catalog.packageJson().dependency("drizzle-orm", "1.0.0-rc.6"),
    Catalog.packageJson().dependency("effect", "4.2.2"),
    Catalog.packageJson().devDependency("drizzle-kit", "1.0.0-rc.6"),
    Catalog.packageJson().script("generate", "drizzle-kit generate"),
    Catalog.packageJson().script("migrate", "node src/migrate.ts"),
  ],
})
