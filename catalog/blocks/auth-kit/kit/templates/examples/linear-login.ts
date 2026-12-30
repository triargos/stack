import { Config, Context, Effect, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import * as AuthMethod from "../src/auth-method.ts"
import type { EmailAddress } from "../src/login.ts"
import { CodeInvalidError } from "./code-invalid-error.ts"

export class WorkspaceNotAllowedError extends Schema.TaggedError<WorkspaceNotAllowedError>()(
  "WorkspaceNotAllowedError",
  {},
  { httpApiStatus: 403 },
) {}

export const LinearLogin = AuthMethod.make("Linear", {
  start: { success: Schema.Struct({ url: Schema.String }) },
  confirm: {
    payload: Schema.Struct({ state: Schema.String, code: Schema.String }),
    details: Schema.Struct({ workspaceId: Schema.String }),
    error: [CodeInvalidError, WorkspaceNotAllowedError],
  },
})

export class LinearService extends Context.Service<
  LinearService,
  {
    loginUrl(state: string): string
    findUser(
      code: string,
    ): Effect.Effect<{ readonly email: EmailAddress; readonly workspaceId: string }, CodeInvalidError>
  }
>()("@repo/auth-kit/examples/linear-login/LinearService") {}

const LinearChallenge = Schema.Struct({ state: Schema.String })

export const LinearLoginLayer = AuthMethod.layer(
  LinearLogin,
  LinearChallenge,
  Effect.gen(function* () {
    const allowedWorkspaceId = yield* Config.String("LOGIN_LINEAR_WORKSPACE_ID")
    const linear = yield* LinearService
    const secureRandom = yield* SecureRandom.SecureRandom

    return {
      start: () =>
        Effect.map(secureRandom.uuidV4(), (state) => ({
          challenge: { state },
          success: { url: linear.loginUrl(state) },
        })),

      confirm: Effect.fnUntraced(function* ({ state, code }, challenge) {
        const user = yield* state === challenge.state ? linear.findUser(code) : CodeInvalidError.make({})

        return user.workspaceId === allowedWorkspaceId ? user : yield* WorkspaceNotAllowedError.make({})
      }),
    } satisfies AuthMethod.Handlers<typeof LinearLogin, typeof LinearChallenge>
  }),
)
