import * as Catalog from "@stack-effect/author"
import { copyTemplates } from "../../templates.ts"
import { DomainLayer, DomainPackage } from "../domain/domain.ts"
import { Package } from "../package/package.ts"

export const ApplicationPackage = Package.named("application")

export const ApplicationLayer = Catalog.module("application-layer", {
  title: "Application layer",
  description: "Use cases, ports, policies. Imports domain.",
  visibility: "internal",
  on: [ApplicationPackage],
  supportedRuntimes: ["node"],
  dependencies: [Catalog.requiresModule(DomainLayer, { on: DomainPackage })],
  contributions: [
    copyTemplates("targets/application"),
    Catalog.packageJson().workspace("@repo/domain"),
  ],
})
