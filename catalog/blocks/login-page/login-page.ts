import * as Catalog from "@stack-effect/author"
import { Server } from "../../targets/server/server.ts"
import { addPage, copyTemplates, replaceTemplate } from "../../templates.ts"
import { Login } from "../login/login.ts"
import { Ui } from "../ui/ui.ts"
import { Web } from "../web/web.ts"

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
    ...addPage({
      route: "Login",
      url: 'Route.make("/login", { search: { code: Schema.optionalKey(Schema.String) } })',
      urlUsesSchema: true,
      name: "LoginPage",
      from: "./login/login-page.ts",
      view: "({ search }) => LoginPage(h, { props: search })",
    }),
    ...addPage({
      route: "OAuthLogin",
      url: 'Route.make("/login/:slug", { params: { slug: Schema.String }, search: { code: Schema.optionalKey(Schema.String), state: Schema.optionalKey(Schema.String), error: Schema.optionalKey(Schema.String) } })',
      urlUsesSchema: true,
      name: "OAuthLoginPage",
      from: "./login/oauth-login-page.ts",
      view: "({ params, search }) => OAuthLoginPage(h, { props: { ...params, ...search } })",
    }),
    ...addPage({
      route: "Security",
      url: 'Route.make("/security")',
      name: "SecurityPage",
      from: "./login/security-page.ts",
      view: "() => SecurityPage(h, {})",
    }),
    Catalog.typescript(Catalog.targetPath("src/app.ts"), {
      from: "./login/login-dialog.ts",
      named: ["LoginDialog"],
    }).callArgument({ target: "App", call: "h.main", argument: "LoginDialog(h, {})" }),
    Catalog.packageJson().workspace("@repo/auth-kit"),
    Catalog.packageJson().workspace("@repo/domain"),
    Catalog.packageJson().dependency("uqr", "0.1.3"),
  ],
})
