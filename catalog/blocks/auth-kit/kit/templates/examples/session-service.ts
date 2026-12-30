import { Context, Effect, Layer, type Option, Schema } from "effect"
import type { HttpServerRequest } from "effect/http"
import { HttpApiMiddleware } from "effect/http-api"
import { CurrentLogin, EmailAddress, type Login } from "../src/login.ts"
import { NotLoggedInError } from "../src/login-error.ts"

export const User = Schema.Struct({
  id: Schema.String,
  email: EmailAddress,
  role: Schema.Literals(["member", "admin"]),
  tenant: Schema.String,
})

export type User = typeof User.Type

export class CurrentUser extends Context.Service<CurrentUser, User>()(
  "@repo/auth-kit/examples/session-service/CurrentUser",
) {}

export class UserService extends Context.Service<
  UserService,
  {
    findById(id: string): Effect.Effect<Option.Option<User>>
    findOrCreate(email: EmailAddress): Effect.Effect<User>
  }
>()("@repo/auth-kit/examples/session-service/UserService") {}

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
    create(session: { readonly userId: string; readonly login: Login }): SessionEffect<void>
    readonly current: SessionEffect<Option.Option<{ readonly user: User; readonly login: Login }>>
    readonly end: SessionEffect<void>
    readonly endOthers: SessionEffect<void>
  }
>()("@repo/auth-kit/examples/session-service/SessionService") {}

export class RequireLogin extends HttpApiMiddleware.Service<
  RequireLogin,
  { provides: CurrentUser | CurrentLogin }
>()("@repo/auth-kit/examples/session-service/RequireLogin", { error: NotLoggedInError }) {}

export const RequireLoginLayer = Layer.effect(
  RequireLogin,
  Effect.gen(function* () {
    const sessions = yield* SessionService

    return Effect.fnUntraced(function* (endpoint) {
      const session = yield* sessions.current
      const { user, login } = yield* Effect.fromOption(session, () => NotLoggedInError.make({}))

      return yield* endpoint.pipe(
        Effect.provideService(CurrentUser, user),
        Effect.provideService(CurrentLogin, login),
      )
    })
  }),
)
