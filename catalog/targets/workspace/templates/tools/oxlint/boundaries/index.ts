import { defineRule, eslintCompatPlugin } from "@oxlint/plugins"
import type { ESTree } from "@oxlint/plugins"

// These rules only detect a use. Where it is allowed is set by `overrides` in .oxlintrc.json.

/** Every runner Effect exports: runPromise, runSync, runFork, runCallback, and their Exit and With forms. */
const isRunFunction = (name: string): boolean => /^run[A-Z]/.test(name)

const importedName = (specifier: ESTree.ImportSpecifier): string =>
  specifier.imported.type === "Identifier" ? specifier.imported.name : specifier.imported.value

const propertyName = (node: ESTree.MemberExpression): string | undefined => {
  if (!node.computed && node.property.type === "Identifier") {
    return node.property.name
  }

  if (node.computed && node.property.type === "Literal" && typeof node.property.value === "string") {
    return node.property.value
  }

  return undefined
}

/** `Effect.runPromise`, `Fx.runPromise`, `E.Effect.runPromise` and `import { runPromise } from "effect/Effect"`. */
const noEffectRun = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No file runs an Effect by hand." },
    messages: {
      run: "Don't call Effect.{{name}}: return the Effect. The entrypoint runs the program with NodeRuntime.runMain, and tests use it.effect.",
    },
  },
  createOnce(context) {
    const effectModuleNames = new Set<string>()
    const effectRootNames = new Set<string>()

    const isEffectModule = (node: ESTree.Node): boolean =>
      (node.type === "Identifier" && effectModuleNames.has(node.name)) ||
      (node.type === "MemberExpression" &&
        node.object.type === "Identifier" &&
        effectRootNames.has(node.object.name) &&
        propertyName(node) === "Effect")

    return {
      Program() {
        effectModuleNames.clear()
        effectRootNames.clear()
      },
      ImportDeclaration(node) {
        const source = node.source.value
        if (source !== "effect" && source !== "effect/Effect") {
          return
        }

        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportNamespaceSpecifier") {
            const names = source === "effect" ? effectRootNames : effectModuleNames
            names.add(specifier.local.name)
          }

          if (specifier.type !== "ImportSpecifier") {
            continue
          }

          const name = importedName(specifier)
          if (source === "effect" && name === "Effect") {
            effectModuleNames.add(specifier.local.name)
          }

          if (source === "effect/Effect" && isRunFunction(name)) {
            context.report({ node: specifier, messageId: "run", data: { name } })
          }
        }
      },
      MemberExpression(node) {
        const name = propertyName(node)
        if (name !== undefined && isRunFunction(name) && isEffectModule(node.object)) {
          context.report({ node, messageId: "run", data: { name } })
        }
      },
    }
  },
})

/** `NodeRuntime.runMain(...)`, `.pipe(NodeRuntime.runMain)` and `import { runMain } from "@effect/platform-node/NodeRuntime"`. */
const noRunMain = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Only an entrypoint (apps/*/src/main.ts) starts the program." },
    messages: {
      runMain: "Don't call runMain here: only an entrypoint (apps/*/src/main.ts) starts the program.",
    },
  },
  createOnce(context) {
    return {
      ImportSpecifier(node) {
        if (importedName(node) === "runMain") {
          context.report({ node, messageId: "runMain" })
        }
      },
      MemberExpression(node) {
        if (propertyName(node) === "runMain") {
          context.report({ node, messageId: "runMain" })
        }
      },
    }
  },
})

const isProcess = (node: ESTree.Node): boolean =>
  (node.type === "Identifier" && node.name === "process") ||
  (node.type === "MemberExpression" &&
    node.object.type === "Identifier" &&
    node.object.name === "globalThis" &&
    propertyName(node) === "process")

const isEnvKey = (property: ESTree.ObjectPattern["properties"][number]): boolean =>
  property.type === "Property" &&
  ((property.key.type === "Identifier" && property.key.name === "env") ||
    (property.key.type === "Literal" && property.key.value === "env"))

/** `process.env`, `process["env"]`, `globalThis.process.env` and `const { env } = process`. */
const noProcessEnv = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Read process.env only in config files (src/config/, *.config.ts)." },
    messages: {
      env: "Read process.env only in config files (src/config/, *.config.ts): read the value with Effect's Config.",
    },
  },
  createOnce(context) {
    return {
      MemberExpression(node) {
        if (isProcess(node.object) && propertyName(node) === "env") {
          context.report({ node, messageId: "env" })
        }
      },
      VariableDeclarator(node) {
        if (node.init !== null && isProcess(node.init) && node.id.type === "ObjectPattern") {
          if (node.id.properties.some(isEnvKey)) {
            context.report({ node, messageId: "env" })
          }
        }
      },
    }
  },
})

export default eslintCompatPlugin({
  meta: { name: "boundaries" },
  rules: { "no-effect-run": noEffectRun, "no-run-main": noRunMain, "no-process-env": noProcessEnv },
})
