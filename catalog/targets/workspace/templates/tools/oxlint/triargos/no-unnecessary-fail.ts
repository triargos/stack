import { defineRule } from "@oxlint/plugins"
import type { ESTree } from "@oxlint/plugins"
import * as String from "effect/String"

const getMember = (node: ESTree.Node) =>
  node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier"
    ? { object: node.object, name: node.property.name }
    : undefined

/** `NotFoundError.make(…)`, or `Module.NotFoundError.make(…)`. A plain `new Error()` is no Effect, and is not meant. */
const createsTaggedError = (node: ESTree.Node | undefined) => {
  const callee = node?.type === "CallExpression" ? getMember(node.callee) : undefined

  if (callee?.name !== "make") {
    return false
  }

  const { object } = callee
  const name = object.type === "Identifier" ? object.name : getMember(object)?.name

  return name !== undefined && String.endsWith("Error")(name)
}

/**
 * Reports `Effect.fail(NotFoundError.make({}))`: a tagged error is an Effect that fails with itself.
 * `effecttsgo/unnecessary-fail-yieldable-error` reports it only behind a `yield*`, and not where it is returned.
 */
export const noUnnecessaryFail = defineRule({
  meta: {
    type: "suggestion" as const,
    fixable: "code" as const,
    messages: {
      unnecessary:
        "A tagged error is an Effect that fails with itself: leave out `Effect.fail`. If the types then no longer fit, because a callback returns an Effect or an error, `yield*` it in an `Effect.gen`.",
    },
  },
  createOnce(context) {
    return {
      CallExpression: (node) => {
        const callee = getMember(node.callee)
        const [error] = node.arguments

        const isEffectFail =
          callee?.name === "fail" && callee.object.type === "Identifier" && callee.object.name === "Effect"

        if (isEffectFail && error !== undefined && createsTaggedError(error)) {
          context.report({
            node,
            messageId: "unnecessary",
            fix: (fixer) => fixer.replaceText(node, context.sourceCode.getText(error)),
          })
        }
      },
    }
  },
})
