import * as Catalog from "@stack-effect/author"
import { ModulesPackage } from "../../targets/modules/modules.ts"
import { ContractPackage } from "../../targets/contract/contract.ts"
import { DbPackage } from "../../targets/db/db.ts"
import { DomainPackage } from "../../targets/domain/domain.ts"
import { Server } from "../../targets/server/server.ts"
import { Email } from "../email/email.ts"
import { copyTemplates, replaceTemplate } from "../../templates.ts"

const exportFile = (subpath: string, file: string) => Catalog.packageJson().export(subpath, file)

const apiGroup = (from: string, name: string) =>
  Catalog.typescript(Catalog.targetPath("src/api.ts"), { from, named: [name] }).callArgument({
    target: "Api",
    call: 'HttpApi.make("api").add',
    argument: name,
  })

const table = (field: string, from: string, name: string) =>
  Catalog.typescript(Catalog.targetPath("src/schema.ts"), { from, named: [name] }).objectField({
    target: "relations",
    call: "defineRelations",
    field,
    value: name,
  })

const controller = (from: string, name: string) =>
  Catalog.mergeLayer(Catalog.targetPath("src/main.ts"), { into: "Controllers", from, name })

const LoginDomain = Catalog.module("login-domain", {
  title: "Login: domain",
  description: "Login attempts, two-factor authentication, and what a recent login is",
  visibility: "internal",
  on: [DomainPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/login/domain"),
    exportFile("./email-address", "./src/user/email-address.ts"),
    exportFile("./user-repository", "./src/user/user-repository.ts"),
    exportFile("./user-error", "./src/user/user-error.ts"),
    exportFile("./login-policy", "./src/user/login-policy.ts"),
    exportFile("./recent-login", "./src/session/recent-login.ts"),
    exportFile("./login-attempt", "./src/login/login-attempt.ts"),
    exportFile("./login-attempt-repository", "./src/login/login-attempt-repository.ts"),
    exportFile("./login-error", "./src/login/login-error.ts"),
    exportFile("./two-factor", "./src/two-factor/two-factor.ts"),
    exportFile("./two-factor-repository", "./src/two-factor/two-factor-repository.ts"),
    exportFile("./two-factor-error", "./src/two-factor/two-factor-error.ts"),
  ],
})

const LoginContract = Catalog.module("login-contract", {
  title: "Login: contract",
  description: "The login, session and twoFactor groups, and RecentLoginMiddleware",
  visibility: "internal",
  on: [ContractPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/login/contract"),
    exportFile("./login", "./src/login/login-api.ts"),
    exportFile("./session", "./src/session/session-api.ts"),
    exportFile("./two-factor", "./src/two-factor/two-factor-api.ts"),
    exportFile("./recent-login", "./src/session/recent-login.ts"),
    exportFile("./login-http-errors", "./src/login/login-http-errors.ts"),
    exportFile("./two-factor-http-errors", "./src/two-factor/two-factor-http-errors.ts"),
    apiGroup("./login/login-api.ts", "LoginApi"),
    apiGroup("./session/session-api.ts", "SessionApi"),
    apiGroup("./two-factor/two-factor-api.ts", "TwoFactorApi"),
  ],
})

const LoginDb = Catalog.module("login-db", {
  title: "Login: db",
  description: "The user, session, login_attempt and two_factor tables, and their migration",
  visibility: "internal",
  on: [DbPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/login/db"),
    exportFile("./user-table", "./src/user-table.ts"),
    exportFile("./login-attempt-table", "./src/login-attempt-table.ts"),
    exportFile("./two-factor-table", "./src/two-factor-table.ts"),
    table("user", "./user-table.ts", "userTable"),
    table("session", "./session-table.ts", "sessionTable"),
    table("loginAttempt", "./login-attempt-table.ts", "loginAttemptTable"),
    table("twoFactor", "./two-factor-table.ts", "twoFactorTable"),
  ],
})

const LoginModules = Catalog.module("login-modules", {
  title: "Login: modules",
  description: "LoginService, UserService, TwoFactorService, EncryptionService, and Sessions on Better Auth",
  visibility: "internal",
  on: [ModulesPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/login/modules"),
    exportFile("./sessions", "./src/session/application/sessions.ts"),
    exportFile("./response-cookies", "./src/session/application/response-cookies.ts"),
    exportFile("./better-auth-sessions", "./src/session/infrastructure/better-auth-sessions.ts"),
    exportFile("./login-service", "./src/login/application/login-service.ts"),
    exportFile("./two-factor-service", "./src/two-factor/application/two-factor-service.ts"),
    exportFile("./authenticator-codes", "./src/two-factor/application/authenticator-codes.ts"),
    exportFile("./encryption-service", "./src/encryption/application/encryption-service.ts"),
    exportFile("./aes-encryption-service", "./src/encryption/infrastructure/aes-encryption-service.ts"),
    exportFile("./user-service", "./src/user/application/user-service.ts"),
    Catalog.packageJson().dependency("better-auth", "1.7.32"),
    Catalog.packageJson().dependency("better-auth-effect", "1.0.3"),
  ],
})

export const Login = Catalog.module("login", {
  conflictsWith: ["auth-kit"],
  title: "Login",
  description: "Login with an emailed code, sessions, and two-factor authentication for who turns it on",
  on: [Server],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(Email, { on: Server.named("") }),
    Catalog.requiresModule(LoginDomain, { on: DomainPackage }),
    Catalog.requiresModule(LoginContract, { on: ContractPackage }),
    Catalog.requiresModule(LoginDb, { on: DbPackage }),
    Catalog.requiresModule(LoginModules, { on: ModulesPackage }),
  ],
  contributions: [
    copyTemplates("blocks/login/server"),
    replaceTemplate("src/identity.ts", { from: "blocks/login/replacements", over: "targets/server" }),
    controller("./login/login-controller.ts", "LoginControllerLayer"),
    controller("./session/session-controller.ts", "SessionControllerLayer"),
    controller("./two-factor/two-factor-controller.ts", "TwoFactorControllerLayer"),
    Catalog.envExample("LOGIN_EMAIL_DOMAINS", {
      group: "Login",
      comment: "Whose addresses may log in, as example.com,example.org. `*` is everyone.",
      value: "*",
    }),
    Catalog.envExample("REGISTRATION", {
      group: "Login",
      comment: "`open`: a first login makes a user. `closed`: only who is a user already can log in.",
      value: "open",
    }),
    Catalog.envExample("SESSION_SECRET", {
      group: "Login",
      comment: "Signs the session cookies: openssl rand -base64 32",
      value: "",
    }),
    Catalog.envExample("ENCRYPTION_KEYS", {
      group: "Login",
      comment:
        "Encrypts secrets in the database: openssl rand -base64 32. To change it, put the new key first: new,old",
      value: "",
    }),
  ],
})

export const loginDefinitions = [LoginDomain, LoginContract, LoginDb, LoginModules, Login]
