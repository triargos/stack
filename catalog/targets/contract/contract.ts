import * as Catalog from "@stack-effect/author"
import { copyTemplates } from "../../templates.ts"
import { DomainLayer, DomainPackage } from "../domain/domain.ts"
import { Package } from "../package/package.ts"

export const ContractPackage = Package.named("contract")

export const ContractLayer = Catalog.module("contract-layer", {
  title: "Contract layer",
  description: "HttpApi groups and row schemas. Imports domain.",
  visibility: "internal",
  on: [ContractPackage],
  supportedRuntimes: ["node"],
  dependencies: [Catalog.requiresModule(DomainLayer, { on: DomainPackage })],
  contributions: [
    copyTemplates("targets/contract"),
    Catalog.packageJson().workspace("@repo/domain"),
    Catalog.packageJson().dependency("effect", "4.2.1"),
  ],
})
