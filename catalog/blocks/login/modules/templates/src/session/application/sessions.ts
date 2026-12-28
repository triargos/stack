import type { CurrentUser } from "@repo/contract/identity"
import type { UserId } from "@repo/domain/user"
import { Context, type Effect, type Option } from "effect"
import type { HttpServerRequest } from "effect/http/HttpServerRequest"
import type { ResponseCookies } from "./response-cookies.ts"

type ChangesSession = Effect.Effect<void, never, HttpServerRequest | ResponseCookies>

/**
 * A session is one login: to renew it, start another.
 *
 * @effect-expect-leaking HttpServerRequest
 */
export class Sessions extends Context.Service<
  Sessions,
  {
    readonly findCurrentUser: Effect.Effect<Option.Option<CurrentUser["Service"]>, never, HttpServerRequest>
    startSession(input: { readonly userId: UserId }): ChangesSession
    readonly endSession: ChangesSession
    readonly endOtherSessions: ChangesSession
  }
>()("@repo/modules/session/application/sessions") {}
