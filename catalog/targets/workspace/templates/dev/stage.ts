import { AlchemyContext } from "alchemy/AlchemyContext"
import { localState } from "alchemy/State"
import { State } from "alchemy/State/State"
import { Effect, Layer, Schema, String } from "effect"
import { CliError } from "effect/cli"
import { fileURLToPath } from "node:url"

export const repoRoot = String.replace(/\/$/, "")(fileURLToPath(new URL("..", import.meta.url)))

/** The stack's name, and the app's in the line `pnpm dev` prints once it answers. */
export const appName = "{{stack:projectName}}"

// One stage per worktree: each worktree has its own `.alchemy/`, and Docker names carry a random instance id.
export const stage = "local"

const dotAlchemy = `${repoRoot}/.alchemy`

/** What the stack (`stack.ts`) returns; Alchemy records it after every full start. */
export const StageOutput = Schema.Struct({
  url: Schema.String,
  env: Schema.Struct({ DATABASE_URL: Schema.Redacted(Schema.String), PORT: Schema.String }),
  postgres: Schema.Struct({ container: Schema.String }),
})

export type StageOutput = typeof StageOutput.Type

export class NotStartedError extends Schema.TaggedError<NotStartedError, { readonly brand: unique symbol }>()(
  "NotStartedError",
  {},
) {
  override get [CliError.userMessage]() {
    return "The stage has not started yet: run `pnpm dev` first."
  }
}

/** The stage's state store, where `alchemy dev` keeps it. */
export const stateStore = localState().pipe(
  Layer.provide(Layer.succeed(AlchemyContext, { dotAlchemy, dev: false, adopt: false })),
)

/** The stage's values as its last full start left them. */
export const stageOutput = Effect.gen(function* () {
  const openState = yield* State
  const state = yield* openState
  const output = yield* state.getOutput({ stack: appName, stage })

  if (output === undefined) {
    return yield* NotStartedError.make({})
  }

  return yield* Schema.decodeUnknownEffect(StageOutput)(output)
})
