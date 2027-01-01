import * as Catalog from "@stack-effect/author"
import { ContractPackage } from "../../targets/contract/contract.ts"
import { DbPackage } from "../../targets/db/db.ts"
import { ModulesPackage } from "../../targets/modules/modules.ts"
import { Package } from "../../targets/package/package.ts"
import { Server } from "../../targets/server/server.ts"
import { addTable, addToApi, copyTemplates, exportFile, replaceTemplate } from "../../templates.ts"

const AuthKitPackage = Package.named("auth-kit")

const AuthKitCore = Catalog.module("auth-kit-core", {
  title: "AuthKit: core",
  description: "AuthMethod, AuthPolicy and AuthFlow, with examples of each",
  visibility: "internal",
  on: [AuthKitPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/auth-kit/kit"),
    exportFile("./auth-flow", "./src/auth-flow.ts"),
    exportFile("./auth-method", "./src/auth-method.ts"),
    exportFile("./auth-policy", "./src/auth-policy.ts"),
    exportFile("./client-network", "./src/client-network.ts"),
    exportFile("./login", "./src/login.ts"),
    exportFile("./login-error", "./src/login-error.ts"),
    exportFile("./login-process", "./src/login-process.ts"),
    exportFile("./oauth-login", "./src/oauth-login.ts"),
    Catalog.packageJson().dependency("effect", "4.2.2"),
    Catalog.packageJson().devDependency("@effect/platform-node", "4.2.2"),
    Catalog.packageJson().devDependency("better-auth", "1.7.32"),
  ],
})

const AuthKitDb = Catalog.module("auth-kit-db", {
  title: "AuthKit: db",
  description:
    "The user, session, login_process and rate_limit tables, their migration, and the rate limiter's store",
  visibility: "internal",
  on: [DbPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/auth-kit/db"),
    exportFile("./login-process-table", "./src/login-process-table.ts"),
    exportFile("./session-table", "./src/session-table.ts"),
    exportFile("./user-table", "./src/user-table.ts"),
    exportFile("./postgres-rate-limiter-store", "./src/postgres-rate-limiter-store.ts"),
    addTable("user", "userTable", "./user-table.ts"),
    addTable("session", "sessionTable", "./session-table.ts"),
    addTable("loginProcess", "loginProcessTable", "./login-process-table.ts"),
    addTable("rateLimit", "rateLimitTable", "./rate-limit-table.ts"),
  ],
})

const AuthKitContract = Catalog.module("auth-kit-contract", {
  title: "AuthKit: contract",
  description:
    "CurrentUser and IdentityMiddleware, the session's endpoints, and the policies every login needs",
  visibility: "internal",
  on: [ContractPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/auth-kit/contract"),
    replaceTemplate("src/identity.ts", {
      from: "blocks/auth-kit/replacements/contract",
      over: "targets/contract",
    }),
    exportFile("./login-policies", "./src/login/login-policies.ts"),
    exportFile("./session", "./src/session/session-api.ts"),
    addToApi("SessionApi", "./session/session-api.ts"),
    Catalog.packageJson().workspace("@repo/auth-kit"),
  ],
})

const AuthKitModules = Catalog.module("auth-kit-modules", {
  title: "AuthKit: modules",
  description: "Sessions on Better Auth, logins and limits on PostgreSQL, encryption, and UserService",
  visibility: "internal",
  on: [ModulesPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/auth-kit/modules"),
    exportFile("./user-service", "./src/user/application/user-service.ts"),
    exportFile("./session-service", "./src/session/application/session-service.ts"),
    exportFile(
      "./better-auth-session-service",
      "./src/session/infrastructure/better-auth-session-service.ts",
    ),
    exportFile("./identity-layer", "./src/session/identity-layer.ts"),
    exportFile("./login-policy-layers", "./src/login/login-policy-layers.ts"),
    Catalog.packageJson().workspace("@repo/auth-kit"),
    Catalog.packageJson().dependency("better-auth", "1.7.32"),
    Catalog.packageJson().dependency("better-auth-effect", "1.0.3"),
    Catalog.packageJson().devDependency("@effect/platform-node", "4.2.2"),
  ],
})

export const AuthKit = Catalog.module("auth-kit", {
  title: "AuthKit",
  description: "Sessions, users, and the parts to build a login from: methods, policies and a flow",
  on: [Server],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(AuthKitCore, { on: AuthKitPackage }),
    Catalog.requiresModule(AuthKitContract, { on: ContractPackage }),
    Catalog.requiresModule(AuthKitDb, { on: DbPackage }),
    Catalog.requiresModule(AuthKitModules, { on: ModulesPackage }),
  ],
  contributions: [
    copyTemplates("blocks/auth-kit/server"),
    replaceTemplate("src/identity.ts", {
      from: "blocks/auth-kit/replacements/server",
      over: "targets/server",
    }),
    Catalog.mergeLayer(Catalog.targetPath("src/main.ts"), {
      into: "Controllers",
      from: "./session/session-controller.ts",
      name: "SessionControllerLayer",
    }),
    Catalog.packageJson().workspace("@repo/auth-kit"),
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
    Catalog.envExample("ENCRYPTION_KEY", {
      group: "Login",
      comment:
        "Encrypts secrets in the database: openssl rand -base64 32. After a change, two-factor authentication needs a recovery code.",
      value: "",
    }),
    Catalog.envExample("SESSION_SECRET", {
      group: "Login",
      comment: "Signs the session cookies: openssl rand -base64 32",
      value: "",
    }),
  ],
})

export const authKitDefinitions = [AuthKitCore, AuthKitContract, AuthKitDb, AuthKitModules, AuthKit]
