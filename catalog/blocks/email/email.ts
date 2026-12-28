import * as Catalog from "@stack-effect/author"
import { ModulesPackage } from "../../targets/modules/modules.ts"
import { Server } from "../../targets/server/server.ts"
import { copyTemplates } from "../../templates.ts"

const EmailModules = Catalog.module("email-modules", {
  title: "Email: modules",
  description: "The EmailSender port, and its layers for the console and for Resend",
  visibility: "internal",
  on: [ModulesPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/email/modules"),
    Catalog.packageJson().export("./email-sender", "./src/email/application/email-sender.ts"),
    Catalog.packageJson().export(
      "./console-email-sender",
      "./src/email/infrastructure/console-email-sender.ts",
    ),
    Catalog.packageJson().export(
      "./resend-email-sender",
      "./src/email/infrastructure/resend-email-sender.ts",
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
    copyTemplates("blocks/email/server"),
    Catalog.envExample("EMAIL_SENDER", {
      group: "Email",
      comment: "`console` prints emails, `resend` sends them (src/email.ts).",
      value: "console",
    }),
    Catalog.envExample("EMAIL_FROM", {
      group: "Email",
      comment: "The sender of the app's emails. For `resend`.",
      commented: true,
    }),
    Catalog.envExample("RESEND_API_KEY", {
      group: "Email",
      comment: "An API key that may only send. For `resend`.",
      commented: true,
    }),
  ],
})

export const emailDefinitions = [EmailModules, Email]
