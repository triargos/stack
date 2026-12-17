import * as Catalog from "@stack-effect/author"
import { copyTemplates } from "../../templates.ts"
import { Package } from "../package/package.ts"

export const DomainPackage = Package.named("domain")

export const DomainLayer = Catalog.module("domain-layer", {
  title: "Domain layer",
  description: "Aggregates, states, rules, events. Imports nothing.",
  visibility: "internal",
  on: [DomainPackage],
  supportedRuntimes: ["node"],
  contributions: [copyTemplates("targets/domain"), Catalog.packageJson().dependency("effect", "4.2.1")],
})
