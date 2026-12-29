import * as Catalog from "@stack-effect/author"
import { Server } from "../../targets/server/server.ts"
import { copyTemplates, replaceTemplate } from "../../templates.ts"
import { Login } from "../login/login.ts"
import { Ui } from "../ui/ui.ts"
import { Web } from "../web/web.ts"

const route = (field: string, value: string) =>
  Catalog.typescript(Catalog.targetPath("src/routes.ts"), { from: "effect", named: ["Schema"] }).objectField({
    target: "AppRoute",
    call: "Route.union",
    field,
    value,
  })

const page = (field: string, from: string, name: string, value: string) =>
  Catalog.typescript(Catalog.targetPath("src/app.ts"), { from, named: [name] }).objectField({
    target: "App",
    call: "AppRoute.match",
    field,
    value,
  })

export const LoginPage = Catalog.module("login-page", {
  title: "Login page",
  description:
    "Asks the person to log in when a request needs it, and a /security page for two-factor authentication",
  on: [Web],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(Login, { on: Server.named("") }),
    Catalog.requiresModule(Ui, { on: Web.named("") }),
  ],
  contributions: [
    copyTemplates("blocks/login-page"),
    replaceTemplate("src/http-client.ts", { from: "blocks/login-page/replacements", over: "blocks/web/web" }),
    route("Login", 'Route.make("/login", { search: { code: Schema.optionalKey(Schema.String) } })'),
    Catalog.typescript(Catalog.targetPath("src/routes.ts")).objectField({
      target: "AppRoute",
      call: "Route.union",
      field: "Security",
      value: 'Route.make("/security")',
    }),
    page("Login", "./login/login-page.ts", "LoginPage", "({ search }) => LoginPage(h, { props: search })"),
    page("Security", "./login/security-page.ts", "SecurityPage", "() => SecurityPage(h, {})"),
    Catalog.typescript(Catalog.targetPath("src/app.ts"), {
      from: "./login/login-dialog.ts",
      named: ["LoginDialog"],
    }).callArgument({ target: "App", call: "h.main", argument: "LoginDialog(h, {})" }),
    Catalog.packageJson().workspace("@repo/domain"),
    Catalog.packageJson().dependency("uqr", "0.1.3"),
    Catalog.packageJson().script("test", "vitest run"),
    Catalog.packageJson().devDependency("@effect/vitest", "4.2.2"),
    Catalog.packageJson().devDependency("vitest", "5.1.2"),
  ],
})
