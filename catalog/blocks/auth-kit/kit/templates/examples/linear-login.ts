import { Config, Context, Effect, Layer, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import * as AuthMethod from "../src/auth-method.ts"
import type { EmailAddress } from "../src/login.ts"
import { CodeInvalidError } from "./code-invalid-error.ts"

export class WorkspaceNotAllowedError extends Schema.TaggedError<
  WorkspaceNotAllowedError,
  { readonly brand: unique symbol }
>()("WorkspaceNotAllowedError", {}, { httpApiStatus: 403 }) {}

export const LinearLogin = AuthMethod.make("Linear", {
  start: { success: Schema.Struct({ url: Schema.String }) },
  confirm: {
    payload: Schema.Struct({ state: Schema.String, code: Schema.String }),
    confirmation: Schema.Struct({ workspaceId: Schema.String }),
    error: [CodeInvalidError, WorkspaceNotAllowedError],
  },
})

export class LinearService extends Context.Service<
  LinearService,
  {
    loginUrl(state: string): string
    /** Takes the code that Linear added to the redirect. Linear accepts it once. */
    findUser(
      code: string,
    ): Effect.Effect<{ readonly email: EmailAddress; readonly workspaceId: string }, CodeInvalidError>
  }
>()("@repo/auth-kit/examples/linear-login/LinearService") {}

export const LinearLoginLayer = Layer.unwrap(
  Effect.gen(function* () {
    const allowedWorkspaceId = yield* Config.String("LOGIN_LINEAR_WORKSPACE_ID")

    return AuthMethod.layer(LinearLogin, {
      challenge: Schema.Struct({ state: Schema.String }),

      start: Effect.fnUntraced(function* () {
        const linear = yield* LinearService
        const secureRandom = yield* SecureRandom.SecureRandom
        const state = yield* secureRandom.uuidV4()

        return { challenge: { state }, success: { url: linear.loginUrl(state) } }
      }),

      confirm: Effect.fnUntraced(function* ({ state, code }, challenge) {
        const linear = yield* LinearService
        const user = yield* state === challenge.state ? linear.findUser(code) : CodeInvalidError.make({})

        return user.workspaceId === allowedWorkspaceId ? user : yield* WorkspaceNotAllowedError.make({})
      }),
    })
  }),
)
