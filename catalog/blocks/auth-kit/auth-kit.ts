import * as Catalog from "@stack-effect/author"
import { ContractPackage } from "../../targets/contract/contract.ts"
import { DbLayer, DbPackage } from "../../targets/db/db.ts"
import { ModulesPackage } from "../../targets/modules/modules.ts"
import { Package } from "../../targets/package/package.ts"
import { Server } from "../../targets/server/server.ts"
import { copyTemplate, copyTemplates } from "../../templates.ts"

const AuthKitPackage = Package.named("auth-kit")

const exportFile = (subpath: string, file: string) => Catalog.packageJson().export(subpath, file)

const table = (field: string, from: string, name: string) =>
  Catalog.typescript(Catalog.targetPath("src/schema.ts"), { from, named: [name] }).objectField({
    target: "relations",
    call: "defineRelations",
    field,
    value: name,
  })

const AuthKitCore = Catalog.module("auth-kit-core", {
  title: "AuthKit: core",
  description: "AuthMethod, AuthPolicy, AuthFlow and AuthSessions, with examples of each",
  visibility: "internal",
  on: [AuthKitPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/auth-kit/kit"),
    exportFile("./AuthFlow", "./src/AuthFlow.ts"),
    exportFile("./AuthMethod", "./src/AuthMethod.ts"),
    exportFile("./AuthPolicy", "./src/AuthPolicy.ts"),
    exportFile("./AuthSessions", "./src/AuthSessions.ts"),
    exportFile("./hashed-rate-limiter-store", "./src/hashed-rate-limiter-store.ts"),
    exportFile("./login", "./src/login.ts"),
    exportFile("./login-error", "./src/login-error.ts"),
    Catalog.packageJson().dependency("effect", "4.2.2"),
    Catalog.packageJson().devDependency("@effect/platform-node", "4.2.2"),
  ],
})

const AuthKitDb = Catalog.module("auth-kit-db", {
  title: "AuthKit: db",
  description:
    "The user, session, rate_limit and effect_persistence tables, their migration, and the rate limiter's store",
  visibility: "internal",
  on: [DbPackage],
  supportedRuntimes: ["node"],
  dependencies: [Catalog.requiresModule(DbLayer, { on: DbPackage })],
  contributions: [
    copyTemplates("blocks/auth-kit/db"),
    copyTemplate("blocks/login/db/templates/src/user-table.ts", Catalog.targetPath("src/user-table.ts")),
    exportFile("./user-table", "./src/user-table.ts"),
    exportFile("./postgres-rate-limiter-store", "./src/postgres-rate-limiter-store.ts"),
    table("user", "./user-table.ts", "userTable"),
    table("session", "./session-table.ts", "sessionTable"),
    table("effectPersistence", "./effect-persistence-table.ts", "effectPersistenceTable"),
    table("rateLimit", "./rate-limit-table.ts", "rateLimitTable"),
  ],
})

const AuthKitContract = Catalog.module("auth-kit-contract", {
  title: "AuthKit: contract",
  description: "Lets the contract declare the app's login",
  visibility: "internal",
  on: [ContractPackage],
  supportedRuntimes: ["node"],
  contributions: [Catalog.packageJson().workspace("@repo/auth-kit")],
})

const AuthKitModules = Catalog.module("auth-kit-modules", {
  title: "AuthKit: modules",
  description: "AuthStorageLayer: sessions on Better Auth, logins and limits on Postgres; and Users",
  visibility: "internal",
  on: [ModulesPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/auth-kit/modules"),
    exportFile("./users", "./src/auth/application/users.ts"),
    exportFile("./drizzle-users", "./src/auth/infrastructure/drizzle-users.ts"),
    exportFile("./auth-storage", "./src/auth/infrastructure/auth-storage.ts"),
    Catalog.packageJson().workspace("@repo/auth-kit"),
    Catalog.packageJson().dependency("better-auth", "1.7.32"),
    Catalog.packageJson().dependency("better-auth-effect", "1.0.3"),
    Catalog.packageJson().devDependency("@effect/platform-node", "4.2.2"),
  ],
})

export const AuthKit = Catalog.module("auth-kit", {
  title: "AuthKit",
  description: "Parts to build your own login from: methods, policies, a flow and sessions",
  on: [Server],
  supportedRuntimes: ["node"],
  // Both bring a `user` and a `session` table.
  conflictsWith: ["login"],
  dependencies: [
    Catalog.requiresModule(AuthKitCore, { on: AuthKitPackage }),
    Catalog.requiresModule(AuthKitContract, { on: ContractPackage }),
    Catalog.requiresModule(AuthKitDb, { on: DbPackage }),
    Catalog.requiresModule(AuthKitModules, { on: ModulesPackage }),
  ],
  contributions: [
    Catalog.packageJson().workspace("@repo/auth-kit"),
    Catalog.envExample("SESSION_SECRET", {
      group: "Login",
      comment: "Signs the session cookies: openssl rand -base64 32",
      value: "",
    }),
  ],
})

export const authKitDefinitions = [AuthKitCore, AuthKitContract, AuthKitDb, AuthKitModules, AuthKit]
