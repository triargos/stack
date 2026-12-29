import * as Catalog from "@stack-effect/author"
import { copyTemplates, replaceTemplate } from "../../templates.ts"
import { Web } from "../web/web.ts"

const replaceWebFile = (file: string) =>
  replaceTemplate(file, { from: "blocks/ui/replacements", over: "blocks/web/web" })

export const Ui = Catalog.module("ui", {
  title: "UI components",
  description: "Tailwind and the shadcn-effect components: a first few, and `ui:add` for the rest",
  on: [Web],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/ui"),
    replaceWebFile("src/style.css"),
    replaceWebFile("tsconfig.json"),
    Catalog.packageJson().script("ui:add", "shadcn add"),
    Catalog.packageJson().dependency("class-variance-authority", "0.7.1"),
    Catalog.packageJson().dependency("clsx", "2.1.1"),
    Catalog.packageJson().dependency("tailwind-merge", "3.7.3"),
    Catalog.packageJson().devDependency("@tailwindcss/vite", "4.3.5"),
    // The CLI, and `shadcn/tailwind.css`, which the theme imports.
    Catalog.packageJson().devDependency("shadcn", "4.24.1"),
    Catalog.packageJson().devDependency("tailwindcss", "4.3.5"),
    Catalog.packageJson().devDependency("tw-animate-css", "1.5.0"),
  ],
})
