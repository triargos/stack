import type { CurrentUser } from "@repo/contract/identity"
import type { UserId } from "@repo/domain/user"
import { Context, type Effect, type Option } from "effect"
import type { HttpServerRequest } from "effect/http/HttpServerRequest"

type InBrowser<A> = Effect.Effect<A, never, HttpServerRequest>

/**
 * A session is one login: to renew it, start another.
 *
 * @effect-expect-leaking HttpServerRequest
 */
export class Sessions extends Context.Service<
  Sessions,
  {
    readonly findCurrentUser: InBrowser<Option.Option<CurrentUser["Service"]>>
    startSession(input: { readonly userId: UserId }): InBrowser<void>
    readonly endSession: InBrowser<void>
    readonly endOtherSessions: InBrowser<void>
  }
>()("@repo/modules/session/application/sessions") {}
