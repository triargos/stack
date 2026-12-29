import * as Catalog from "@stack-effect/author"
import { Package } from "../../targets/package/package.ts"
import { Server } from "../../targets/server/server.ts"
import { copyTemplates } from "../../templates.ts"

const AuthKitPackage = Package.named("auth-kit")

const exportFile = (subpath: string, file: string) => Catalog.packageJson().export(subpath, file)

const AuthKitCore = Catalog.module("auth-kit-core", {
  title: "AuthKit: core",
  description: "AuthMethod, AuthPolicy, AuthFlow and AuthSessions, with examples of each",
  visibility: "internal",
  on: [AuthKitPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/auth-kit/kit"),
    exportFile("./auth-flow", "./src/auth-flow.ts"),
    exportFile("./auth-method", "./src/auth-method.ts"),
    exportFile("./auth-policy", "./src/auth-policy.ts"),
    exportFile("./auth-sessions", "./src/auth-sessions.ts"),
    exportFile("./hashed-rate-limiter-store", "./src/hashed-rate-limiter-store.ts"),
    exportFile("./login", "./src/login.ts"),
    exportFile("./login-error", "./src/login-error.ts"),
    Catalog.packageJson().dependency("effect", "4.2.2"),
    Catalog.packageJson().devDependency("@effect/platform-node", "4.2.2"),
  ],
})

export const AuthKit = Catalog.module("auth-kit", {
  title: "AuthKit",
  description: "The parts to build a login from: methods, policies, a flow and sessions",
  on: [Server],
  supportedRuntimes: ["node"],
  dependencies: [Catalog.requiresModule(AuthKitCore, { on: AuthKitPackage })],
  contributions: [Catalog.packageJson().workspace("@repo/auth-kit")],
})

export const authKitDefinitions = [AuthKitCore, AuthKit]
