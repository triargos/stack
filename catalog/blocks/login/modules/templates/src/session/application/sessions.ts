import type { CurrentUser } from "@repo/contract/identity"
import type { UserId } from "@repo/domain/user"
import { Context, type Effect, type Option } from "effect"
import type { HttpServerRequest } from "effect/http/HttpServerRequest"

type InBrowser<A> = Effect.Effect<A, never, HttpServerRequest>

/**
 * Who is logged in, in which browser. All of it acts on the browser that sent the request, and sets that browser's
 * cookies on the answer by itself.
 *
 * A session is one login: to renew it, start another. So `loggedInAt` never needs an update, and a browser's cookie
 * changes with every login.
 *
 * @effect-expect-leaking HttpServerRequest
 */
export class Sessions extends Context.Service<
  Sessions,
  {
    readonly findCurrentUser: InBrowser<Option.Option<CurrentUser["Service"]>>
    /** Only `LoginService` calls it, once the person has shown who they are. Ends the browser's session before it. */
    startSession(input: { readonly userId: UserId }): InBrowser<void>
    readonly endSession: InBrowser<void>
    /** Logs the current user out of every other browser. */
    readonly endOtherSessions: InBrowser<void>
  }
>()("@repo/modules/session/application/sessions") {}
