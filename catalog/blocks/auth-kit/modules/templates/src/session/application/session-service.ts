import type { Login } from "@repo/auth-kit/login"
import type { User } from "@repo/contract/identity"
import type { UserId } from "@repo/domain/user"
import { Context, type Effect, type Option } from "effect"
import type { HttpServerRequest } from "effect/http"

type SessionEffect<A> = Effect.Effect<A, never, HttpServerRequest.HttpServerRequest>

/**
 * The sessions of the browser that sends the request, and their cookie.
 *
 * @effect-expect-leaking HttpServerRequest
 */
export class SessionService extends Context.Service<
  SessionService,
  {
    /** Ends the session that this browser had. */
    create(session: { readonly userId: UserId; readonly login: Login }): SessionEffect<void>
    readonly current: SessionEffect<Option.Option<{ readonly user: User; readonly login: Login }>>
    readonly end: SessionEffect<void>
    /** Every other session of the same user. */
    readonly endOthers: SessionEffect<void>
  }
>()("@repo/modules/session/application/session-service/SessionService") {}
