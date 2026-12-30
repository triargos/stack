import { linear } from "better-auth/social-providers"
import { Config, Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import * as AuthPolicy from "../src/auth-policy.ts"
import { findAuthentication } from "../src/login.ts"
import { OAuthLoginFailedError } from "../src/login-error.ts"
import * as OAuthLogin from "../src/oauth-login.ts"

export const LinearLogin = OAuthLogin.make("Linear", {
  details: Schema.Struct({ workspaceId: Schema.String }),
})

const WorkspaceAnswer = Schema.Struct({
  data: Schema.Struct({ organization: Schema.Struct({ id: Schema.String }) }),
})

/** Linear does not say whether an address is verified: `LinearWorkspacePolicy` is what makes it safe to trust. */
export const LinearLoginLayer = OAuthLogin.layer(LinearLogin, {
  provider: OAuthLogin.credentials("LINEAR").pipe(Config.map(linear)),
  identify: Effect.fnUntraced(function* (user, tokens) {
    const http = yield* HttpClient.HttpClient

    const { data } = yield* HttpClientRequest.post("https://api.linear.app/graphql").pipe(
      HttpClientRequest.bearerToken(tokens.accessToken ?? ""),
      HttpClientRequest.bodyJsonUnsafe({ query: "{ organization { id } }" }),
      http.execute,
      Effect.flatMap(HttpClientResponse.schemaBodyJson(WorkspaceAnswer)),
      Effect.tapError((error) => Effect.logWarning("Linear did not name the workspace", error)),
      Effect.catchTag(["HttpClientError", "SchemaError"], () => OAuthLoginFailedError.make({})),
    )

    return { email: user.data.email, workspaceId: data.organization.id }
  }),
})

export class WorkspaceNotAllowedError extends Schema.TaggedError<WorkspaceNotAllowedError>()(
  "WorkspaceNotAllowedError",
  {},
  { httpApiStatus: 403 },
) {}

export const LinearWorkspacePolicy = AuthPolicy.make("LinearWorkspace", { error: [WorkspaceNotAllowedError] })

export const LinearWorkspacePolicyLayer = AuthPolicy.layer(
  LinearWorkspacePolicy,
  Effect.gen(function* () {
    const allowedWorkspaceId = yield* Config.String("LOGIN_LINEAR_WORKSPACE_ID")

    return Effect.fnUntraced(function* (login) {
      const linearLogin = yield* findAuthentication(login, LinearLogin)

      const isAllowed = Option.match(linearLogin, {
        onNone: () => true,
        onSome: ({ workspaceId }) => workspaceId === allowedWorkspaceId,
      })

      return yield* isAllowed ? Effect.void : WorkspaceNotAllowedError.make({})
    })
  }),
)
