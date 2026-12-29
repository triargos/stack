import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api"
import { IdentityMiddleware } from "../identity.ts"

export const CurrentUserView = Schema.Struct({ email: Schema.String, name: Schema.String })

export type CurrentUserView = typeof CurrentUserView.Type

export class SessionApi extends HttpApiGroup.make("session")
  .add(
    HttpApiEndpoint.get("getCurrentUser", "/session", { success: CurrentUserView }),
    HttpApiEndpoint.post("logOut", "/session/log-out", { success: HttpApiSchema.NoContent }),
    HttpApiEndpoint.post("logOutOtherBrowsers", "/session/log-out-others", {
      success: HttpApiSchema.NoContent,
    }),
  )
  .middleware(IdentityMiddleware) {}
