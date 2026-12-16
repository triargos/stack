import * as Catalog from "@stack-effect/author"
import { copyTemplates } from "../../templates.ts"

/** One kind for every layer package: Stack Effect names only `package*` kinds `@repo/<name>`. */
export const Package = Catalog.target({
  kind: "package",
  title: "Package",
  description: "A workspace package, one per layer",
  visibility: "internal",
  placement: { root: "packages", defaultDirectory: "shared" },
  supportedRuntimes: ["node"],
  contributions: [copyTemplates("targets/package")],
})
