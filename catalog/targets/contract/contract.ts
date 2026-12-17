import * as Catalog from "@stack-effect/author"
import { copyTemplates } from "../../templates.ts"
import { DomainLayer, DomainPackage } from "../domain/domain.ts"
import { Package } from "../package/package.ts"

export const ContractPackage = Package.named("contract")

export const ContractLayer = Catalog.module("contract-layer", {
  title: "Contract layer",
  description: "The Api, its groups and HTTP errors, and the caller's identity. Imports domain.",
  visibility: "internal",
  on: [ContractPackage],
  supportedRuntimes: ["node"],
  dependencies: [Catalog.requiresModule(DomainLayer, { on: DomainPackage })],
  contributions: [
    copyTemplates("targets/contract"),
    Catalog.packageJson().export("./api", "./src/api.ts"),
    Catalog.packageJson().export("./health", "./src/health-api.ts"),
    Catalog.packageJson().export("./identity", "./src/identity.ts"),
    Catalog.packageJson().workspace("@repo/domain"),
    Catalog.packageJson().dependency("effect", "4.2.1"),
  ],
})
