import { Context, type Effect } from "effect"
import type { Cookies } from "effect/http"

export class ResponseCookies extends Context.Service<
  ResponseCookies,
  {
    set(cookies: Cookies.Cookies): Effect.Effect<void>
  }
>()("@repo/modules/session/application/response-cookies/ResponseCookies") {}
