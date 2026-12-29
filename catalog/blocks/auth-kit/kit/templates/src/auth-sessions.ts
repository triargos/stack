import { Context, Effect, Layer, Option, Schema } from "effect"
import type { HttpServerRequest } from "effect/http"
import { HttpApiMiddleware } from "effect/http-api"
import { capture } from "./capture.ts"
import { CurrentLogin, Login } from "./login.ts"
import { NotLoggedInError } from "./login-error.ts"

type Request = HttpServerRequest.HttpServerRequest

type SessionEffect<A> = Effect.Effect<A, never, Request>

type StoredSession = { readonly userId: string; readonly login: Schema.Json }

/**
 * The sessions of the browser that sends the request. The store also sets and expires the session's cookie.
 *
 * @effect-expect-leaking HttpServerRequest
 */
export class SessionStore extends Context.Service<
  SessionStore,
  {
    readonly create: (session: StoredSession) => SessionEffect<void>
    readonly find: SessionEffect<Option.Option<StoredSession>>
    readonly delete: SessionEffect<void>
    /** Every other session of the same user. */
    readonly deleteOthers: SessionEffect<void>
  }
>()("@repo/auth-kit/auth-sessions/SessionStore") {}

type Sessions<User> = {
  /** Ends the session that this browser had. */
  readonly create: (session: { readonly userId: string; readonly login: Login }) => SessionEffect<void>
  readonly current: SessionEffect<Option.Option<{ readonly user: User; readonly login: Login }>>
  readonly end: SessionEffect<void>
  readonly endOthers: SessionEffect<void>
}

export interface RequireLogin<Name extends string, CurrentUser> {
  readonly requireLogin: Name
  readonly "~effect/http-api/HttpApiMiddleware": {
    readonly provides: CurrentUser | CurrentLogin
    readonly requires: never
    readonly error: typeof NotLoggedInError
    readonly clientError: never
    readonly requiredForClient: false
  }
}

const requireLogin = <Name extends string, CurrentUser>(name: Name) =>
  HttpApiMiddleware.Service<RequireLogin<Name, CurrentUser>, { provides: CurrentUser | CurrentLogin }>()(
    `${name}.RequireLogin`,
    { error: NotLoggedInError },
  )

export interface AuthSessions<Self, Name extends string, CurrentUser, User> extends Context.ServiceClass<
  Self,
  Name,
  Sessions<User>
> {
  readonly user: Context.Key<CurrentUser, User>
  readonly RequireLogin: ReturnType<typeof requireLogin<Name, CurrentUser>>
}

const LoginJson = Schema.toCodecJson(Login)

export const Service =
  <Self>() =>
  <const Name extends string, CurrentUser, User>(
    name: Name,
    { user }: { readonly user: Context.Key<CurrentUser, User> },
  ): AuthSessions<Self, Name, CurrentUser, User> =>
    Object.assign(Context.Service<Self, Sessions<User>>()(name), {
      user,
      RequireLogin: requireLogin<Name, CurrentUser>(name),
    })

export const layer = <Self, Name extends string, CurrentUser, User, R>(
  sessions: AuthSessions<Self, Name, CurrentUser, User>,
  {
    findUser,
  }: { readonly findUser: (userId: string) => Effect.Effect<Option.Option<NoInfer<User>>, never, R> },
) => {
  const RequireLoginLayer = Layer.effect(
    sessions.RequireLogin,
    Effect.gen(function* () {
      const { current } = yield* sessions

      return Effect.fnUntraced(function* (endpoint) {
        const session = yield* current
        const { user, login } = yield* Effect.fromOption(session, () => NotLoggedInError.make({}))

        return yield* endpoint.pipe(
          Effect.provideService(sessions.user, user),
          Effect.provideService(CurrentLogin, login),
        )
      })
    }),
  )

  const SessionsLayer = Layer.effect(
    sessions,
    Effect.gen(function* () {
      const store = yield* SessionStore
      const run = yield* capture<Request, R>()

      return {
        create: Effect.fn(`${sessions.key}.create`)(function* ({ userId, login }) {
          yield* store.delete
          yield* store.create({ userId, login: yield* Schema.encodeEffect(LoginJson)(login) })
        }, Effect.orDie),

        current: Effect.gen(function* () {
          const { userId, login } = yield* Effect.flatMap(store.find, Effect.fromOption)
          const user = yield* findUser(userId).pipe(run, Effect.flatMap(Effect.fromOption))

          return { user, login: yield* Schema.decodeEffect(LoginJson)(login) }
        }).pipe(Effect.option, Effect.withSpan(`${sessions.key}.current`)),

        end: store.delete,
        endOthers: store.deleteOthers,
      }
    }),
  )

  return RequireLoginLayer.pipe(Layer.provideMerge(SessionsLayer))
}
