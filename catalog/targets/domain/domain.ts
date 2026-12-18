import * as Catalog from "@stack-effect/author"
import { copyTemplates } from "../../templates.ts"
import { Package } from "../package/package.ts"

export const DomainPackage = Package.named("domain")

export const DomainLayer = Catalog.module("domain-layer", {
  title: "Domain layer",
  description: "Per module: aggregate, rules, errors, repository port. Imports nothing.",
  visibility: "internal",
  on: [DomainPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("targets/domain"),
    Catalog.packageJson().export("./user", "./src/user/user-id.ts"),
    Catalog.packageJson().dependency("effect", "4.2.1"),
  ],
})
