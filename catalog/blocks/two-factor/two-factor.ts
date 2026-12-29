import * as Catalog from "@stack-effect/author"
import { ContractPackage } from "../../targets/contract/contract.ts"
import { DbPackage } from "../../targets/db/db.ts"
import { DomainPackage } from "../../targets/domain/domain.ts"
import { ModulesPackage } from "../../targets/modules/modules.ts"
import { Server } from "../../targets/server/server.ts"
import { copyTemplates } from "../../templates.ts"
import { AuthKit } from "../auth-kit/auth-kit.ts"
import { Email } from "../email/email.ts"

const exportFile = (subpath: string, file: string) => Catalog.packageJson().export(subpath, file)

const TwoFactorDomain = Catalog.module("two-factor-domain", {
  title: "Two-factor: domain",
  description: "Authenticator secrets, the codes, recovery codes, and the AuthenticatorRepository port",
  visibility: "internal",
  on: [DomainPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/two-factor/domain"),
    exportFile("./two-factor", "./src/two-factor/two-factor.ts"),
    exportFile("./authenticator-repository", "./src/two-factor/authenticator-repository.ts"),
  ],
})

const TwoFactorContract = Catalog.module("two-factor-contract", {
  title: "Two-factor: contract",
  description:
    "TwoFactorLogin and TwoFactorPolicy for a login, and the endpoints that set up an authenticator",
  visibility: "internal",
  on: [ContractPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/two-factor/contract"),
    exportFile("./two-factor-login", "./src/two-factor/two-factor-login.ts"),
    exportFile("./authenticator-api", "./src/two-factor/authenticator-api.ts"),
    Catalog.typescript(Catalog.targetPath("src/api.ts"), {
      from: "./two-factor/authenticator-api.ts",
      named: ["AuthenticatorApi"],
    }).callArgument({ target: "Api", call: 'HttpApi.make("api").add', argument: "AuthenticatorApi" }),
  ],
})

const TwoFactorDb = Catalog.module("two-factor-db", {
  title: "Two-factor: db",
  description: "The authenticator table and its migration",
  visibility: "internal",
  on: [DbPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/two-factor/db"),
    exportFile("./authenticator-table", "./src/authenticator-table.ts"),
    Catalog.typescript(Catalog.targetPath("src/schema.ts"), {
      from: "./authenticator-table.ts",
      named: ["authenticatorTable"],
    }).objectField({
      target: "relations",
      call: "defineRelations",
      field: "authenticator",
      value: "authenticatorTable",
    }),
  ],
})

const TwoFactorModules = Catalog.module("two-factor-modules", {
  title: "Two-factor: modules",
  description: "The TwoFactorService port, its layer on authenticator apps, and EncryptionService",
  visibility: "internal",
  on: [ModulesPackage],
  supportedRuntimes: ["node"],
  contributions: [
    copyTemplates("blocks/two-factor/modules"),
    exportFile("./two-factor-service", "./src/two-factor/application/two-factor-service.ts"),
    exportFile("./two-factor-login-layer", "./src/two-factor/two-factor-login-layer.ts"),
    exportFile("./authenticator-service", "./src/two-factor/application/authenticator-service.ts"),
    exportFile("./authenticator-codes", "./src/two-factor/application/authenticator-codes.ts"),
    exportFile("./encryption-service", "./src/encryption/application/encryption-service.ts"),
    exportFile("./aes-encryption-service", "./src/encryption/infrastructure/aes-encryption-service.ts"),
  ],
})

export const TwoFactor = Catalog.module("two-factor", {
  title: "Two-factor",
  description: "An authenticator app or a recovery code as the second step of a login, for who turns it on",
  on: [Server],
  supportedRuntimes: ["node"],
  dependencies: [
    Catalog.requiresModule(AuthKit, { on: Server.named("") }),
    Catalog.requiresModule(Email, { on: Server.named("") }),
    Catalog.requiresModule(TwoFactorDomain, { on: DomainPackage }),
    Catalog.requiresModule(TwoFactorContract, { on: ContractPackage }),
    Catalog.requiresModule(TwoFactorDb, { on: DbPackage }),
    Catalog.requiresModule(TwoFactorModules, { on: ModulesPackage }),
  ],
  contributions: [
    copyTemplates("blocks/two-factor/server"),
    Catalog.mergeLayer(Catalog.targetPath("src/main.ts"), {
      into: "Controllers",
      from: "./two-factor/authenticator-controller.ts",
      name: "AuthenticatorControllerLayer",
    }),
    Catalog.envExample("ENCRYPTION_KEYS", {
      group: "Login",
      comment:
        "Encrypts secrets in the database: openssl rand -base64 32. To change it, put the new key first: new,old",
      value: "",
    }),
  ],
})

export const twoFactorDefinitions = [
  TwoFactorDomain,
  TwoFactorContract,
  TwoFactorDb,
  TwoFactorModules,
  TwoFactor,
]
