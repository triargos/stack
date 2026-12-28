import * as Catalog from "@stack-effect/author"
import { ModulesPackage } from "../../targets/modules/modules.ts"
import { Server } from "../../targets/server/server.ts"
import { copyTemplates } from "../../templates.ts"

const EmailModules = Catalog.module("email-modules", {
  title: "Email: modules",
  description: "The EmailService port, and its layers for development and production",
  visibility: "internal",
  on: [ModulesPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/email/modules"),
    Catalog.packageJson().export("./email-service", "./src/email/application/email-service.ts"),
    Catalog.packageJson().export(
      "./email-service-layer",
      "./src/email/infrastructure/email-service-layer.ts",
    ),
  ],
})

export const Email = Catalog.module("email", {
  title: "Email",
  description: "Sends the app's emails: to the console in development, through Resend in production",
  on: [Server],
  supportedRuntimes: ["node"],
  dependencies: [Catalog.requiresModule(EmailModules, { on: ModulesPackage })],
  contributions: [
    Catalog.envExample("EMAIL_FROM", {
      group: "Email",
      comment: "The sender of the app's emails. For production, through Resend.",
      commented: true,
    }),
    Catalog.envExample("RESEND_API_KEY", {
      group: "Email",
      comment: "A Resend API key that may only send. For production.",
      commented: true,
    }),
  ],
})

export const emailDefinitions = [EmailModules, Email]
