import { CurrentUser } from "@repo/contract/identity"
import { DbLayer } from "@repo/db/db"
import { UserId } from "@repo/domain/user"
import { betterAuth, type BetterAuthPlugin } from "better-auth"
import { createAuthEndpoint } from "better-auth/api"
import { deleteSessionCookie, setSessionCookie } from "better-auth/cookies"
import { EffectSqlAdapter } from "better-auth-effect"
import { Config, DateTime, Duration, Effect, Layer, Option, Predicate, Redacted, Schema } from "effect"
import { Cookies, HttpServerRequest } from "effect/http"
import { SqlClient } from "effect/sql"
import { ResponseCookies } from "../application/response-cookies.ts"
import { Sessions } from "../application/sessions.ts"

const StartSession = Schema.toStandardSchemaV1(
  Schema.Struct({ userId: UserId, loggedInAt: Schema.DateTimeUtc }),
)

/** `SERVER_ONLY`: no URL reaches it. */
const startSessionPlugin = {
  id: "start-session",
  endpoints: {
    startSession: createAuthEndpoint(
      { method: "POST", metadata: { SERVER_ONLY: true }, body: StartSession },
      // @effect-diagnostics-next-line asyncFunction:off -- Better Auth's endpoints are async functions.
      async (endpoint) => {
        const { authCookies, internalAdapter, secret } = endpoint.context
        const user = await internalAdapter.findUserById(endpoint.body.userId)

        if (user === null) {
          throw new Error(`No user ${endpoint.body.userId}`)
        }

        const previous = await endpoint.getSignedCookie(authCookies.sessionToken.name, secret)

        if (Predicate.isString(previous)) {
          await internalAdapter.deleteSession(previous)
          deleteSessionCookie(endpoint)
        }

        const createdAt = DateTime.toDateUtc(endpoint.body.loggedInAt)
        const session = await internalAdapter.createSession(user.id, false, { createdAt })
        await setSessionCookie(endpoint, { session, user })

        return endpoint.json(null)
      },
    ),
  },
} satisfies BetterAuthPlugin

const SessionSecret = Schema.RedactedFromValue(Schema.String.check(Schema.isMinLength(32)))

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const secret = yield* Config.schema(SessionSecret, "SESSION_SECRET")

  const auth = betterAuth({
    database: yield* EffectSqlAdapter.make(),
    baseURL: yield* Config.String("BASE_URL"),
    secret: Redacted.value(secret),
    telemetry: { enabled: false },
    session: { expiresIn: Duration.toSeconds("7 days"), disableSessionRefresh: true },
    advanced: {
      // `__Host-`: unlike Better Auth's own `__Secure-`, no other subdomain can set it.
      useSecureCookies: false,
      cookies: { session_token: { name: "__Host-session" } },
      defaultCookieAttributes: { secure: true },
      ipAddress: { disableIpTracking: true },
    },
    plugins: [startSessionPlugin],
  })

  const { use } = EffectSqlAdapter.bind(auth)

  const callBetterAuth = Effect.fnUntraced(function* <A>(
    call: (api: typeof auth.api, headers: Headers) => Promise<A>,
  ) {
    const request = yield* HttpServerRequest.HttpServerRequest

    return yield* use((api) => call(api, new Headers(request.headers))).pipe(
      // oxlint-disable-next-line anti-slop/no-reprovide-ambient-service -- the adapter asks each call for the client it was made with; callers of `Sessions` have no use for it.
      Effect.provideService(SqlClient.SqlClient, sql),
      Effect.orDie,
    )
  })

  const changeSession = Effect.fnUntraced(function* (
    call: (api: typeof auth.api, headers: Headers) => Promise<{ readonly headers: Headers }>,
  ) {
    const responseCookies = yield* ResponseCookies
    const { headers } = yield* callBetterAuth(call)
    yield* responseCookies.set(Cookies.fromSetCookie(headers.getSetCookie()))
  })

  return Sessions.of({
    findCurrentUser: callBetterAuth((api, headers) => api.getSession({ headers })).pipe(
      Effect.map(Option.fromNullishOr),
      Effect.map(
        Option.map(({ user, session }) =>
          CurrentUser.of({
            userId: UserId.make(user.id),
            email: user.email,
            name: user.name,
            loggedInAt: DateTime.fromDateUnsafe(session.createdAt),
          }),
        ),
      ),
      Effect.withSpan("BetterAuthSessions.findCurrentUser"),
    ),
    startSession: Effect.fn("BetterAuthSessions.startSession")(function* ({ userId }) {
      const loggedInAt = yield* DateTime.now

      yield* changeSession((api, headers) =>
        api.startSession({ headers, body: { userId, loggedInAt }, returnHeaders: true }),
      )
    }),
    endSession: changeSession((api, headers) => api.signOut({ headers, returnHeaders: true })).pipe(
      Effect.withSpan("BetterAuthSessions.endSession"),
    ),
    endOtherSessions: changeSession((api, headers) =>
      api.revokeOtherSessions({ headers, returnHeaders: true }),
    ).pipe(Effect.withSpan("BetterAuthSessions.endOtherSessions")),
  })
})

export const BetterAuthSessionsLayerNoDeps = Layer.effect(Sessions, make)

export const BetterAuthSessionsLayer = BetterAuthSessionsLayerNoDeps.pipe(Layer.provide(DbLayer))
