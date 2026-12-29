import { defineRule } from "@oxlint/plugins"
import type { ESTree } from "@oxlint/plugins"
import * as Array from "effect/Array"

/**
 * Reports a `mapError` callback that never reads the error it gets: `Effect.mapError(() => new NotFoundError())` also
 * calls an outage "not found", and stays silent when a new error is added above it.
 */
export const noIgnoredMapError = defineRule({
  meta: {
    type: "problem" as const,
    messages: {
      ignored:
        "This `mapError` gives every error the same answer, one added later included. Name the error you mean (`Effect.catchTag('XError', () => new YError())`), fail with it where it starts (`Effect.fromOption(option, () => new YError())`), or use the error in the callback.",
    },
  },
  createOnce(context) {
    const readsError = (handler: ESTree.ArrowFunctionExpression | ESTree.Function) => {
      const [error] = handler.params

      if (error?.type !== "Identifier") {
        return error !== undefined
      }

      return Array.some(
        context.sourceCode.getDeclaredVariables(handler),
        ({ name, references }) => name === error.name && references.length > 0,
      )
    }

    return {
      CallExpression: ({ callee, arguments: args }) => {
        const isMapError =
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.property.type === "Identifier" &&
          callee.property.name === "mapError"

        const handler = args.at(-1)

        if (
          !isMapError ||
          (handler?.type !== "ArrowFunctionExpression" && handler?.type !== "FunctionExpression")
        ) {
          return
        }

        // `mapError(() => notification.id)` names no reason, so it can't name the wrong one.
        if (handler.body?.type !== "MemberExpression" && !readsError(handler)) {
          context.report({ node: handler, messageId: "ignored" })
        }
      },
    }
  },
})
