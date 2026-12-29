import * as Catalog from "@stack-effect/author"
import { Effect } from "effect"
import { authKitDefinitions } from "./blocks/auth-kit/auth-kit.ts"
import { emailDefinitions } from "./blocks/email/email.ts"
import { exampleDefinitions } from "./blocks/example/example.ts"
import { LoginPage } from "./blocks/login-page/login-page.ts"
import { loginDefinitions } from "./blocks/login/login.ts"
import { NotesPage } from "./blocks/notes-page/notes-page.ts"
import { Ui } from "./blocks/ui/ui.ts"
import { webDefinitions } from "./blocks/web/web.ts"
import { twoFactorDefinitions } from "./blocks/two-factor/two-factor.ts"
import { ModulesLayer } from "./targets/modules/modules.ts"
import { ContractLayer } from "./targets/contract/contract.ts"
import { DbLayer } from "./targets/db/db.ts"
import { DomainLayer } from "./targets/domain/domain.ts"
import { Package } from "./targets/package/package.ts"
import { Server, ServerCore } from "./targets/server/server.ts"
import { BaseApp, Workspace } from "./targets/workspace/workspace.ts"

const definitions = [
  Workspace,
  BaseApp,
  Package,
  DomainLayer,
  ModulesLayer,
  ContractLayer,
  DbLayer,
  Server,
  ServerCore,
  ...exampleDefinitions,
  ...webDefinitions,
  Ui,
  NotesPage,
  ...emailDefinitions,
  ...loginDefinitions,
  LoginPage,
  ...authKitDefinitions,
  ...twoFactorDefinitions,
]

export default Catalog.define(
  "stack",
  { finalizeScripts: "allow" },
  Effect.gen(function* () {
    for (const definition of definitions) yield* definition
  }),
).pipe(Effect.provide(Catalog.BuildRoot.layer(".")))
