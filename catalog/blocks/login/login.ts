import * as Catalog from "@stack-effect/author"
import { ContractPackage } from "../../targets/contract/contract.ts"
import { ModulesPackage } from "../../targets/modules/modules.ts"
import { Server } from "../../targets/server/server.ts"
import { copyTemplates } from "../../templates.ts"
import { TwoFactor } from "../two-factor/two-factor.ts"

const exportFile = (subpath: string, file: string) => Catalog.packageJson().export(subpath, file)

const LoginContract = Catalog.module("login-contract", {
  title: "Login: contract",
  description: "EmailLogin, and LoginService: the methods and policies of the app's login",
  visibility: "internal",
  on: [ContractPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/login/contract"),
    exportFile("./login-service", "./src/login/login-service.ts"),
    exportFile("./email-login", "./src/login/email-login.ts"),
    Catalog.typescript(Catalog.targetPath("src/api.ts"), {
      from: "./login/login-service.ts",
      named: ["LoginService"],
    }).callArgument({
      target: "Api",
      call: 'HttpApi.make("api").add',
      argument: "...LoginService.groups",
    }),
  ],
})

const LoginModules = Catalog.module("login-modules", {
  title: "Login: modules",
  description: "Emails the code, and starts the session",
  visibility: "internal",
  on: [ModulesPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/login/modules"),
    exportFile("./login-service-layer", "./src/login/login-service-layer.ts"),
  ],
})

export const Login = Catalog.module("login", {
  title: "Login",
  description: "Login with an emailed code, and two-factor authentication for who turns it on",
  on: [Server],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(TwoFactor, { on: Server.named("") }),
    Catalog.requiresModule(LoginContract, { on: ContractPackage }),
    Catalog.requiresModule(LoginModules, { on: ModulesPackage }),
  ],
  contributions: [
    copyTemplates("blocks/login/server"),
    Catalog.mergeLayer(Catalog.targetPath("src/main.ts"), {
      into: "Controllers",
      from: "./login/login-controller.ts",
      name: "LoginControllerLayer",
    }),
  ],
})

export const loginDefinitions = [LoginContract, LoginModules, Login]
