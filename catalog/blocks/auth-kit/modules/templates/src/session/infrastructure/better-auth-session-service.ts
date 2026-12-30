import { Login } from "@repo/auth-kit/login"
import { Db, DbLayer } from "@repo/db/db"
import { sessionTable } from "@repo/db/session-table"
import { UserId } from "@repo/domain/user"
import { betterAuth, type BetterAuthPlugin } from "better-auth"
import { createAuthEndpoint } from "better-auth/api"
import { deleteSessionCookie, setSessionCookie } from "better-auth/cookies"
import { EffectSqlAdapter } from "better-auth-effect"
import { lt } from "drizzle-orm"
import { Config, DateTime, Duration, Effect, Layer, Option, Redacted, Schema } from "effect"
import { Cookies, HttpEffect, HttpServerRequest, HttpServerResponse } from "effect/http"
import { SqlClient } from "effect/sql"
import { SessionService } from "../application/session-service.ts"

const NewSession = Schema.Struct({ userId: Schema.String, login: Schema.Json })

const FoundSession = Schema.Struct({
  user: Schema.Struct({ id: UserId, email: Schema.String, name: Schema.String }),
  session: Schema.Struct({ login: Login }),
})

/** `SERVER_ONLY`: no URL reaches these. */
const sessionPlugin = {
  id: "session",
  endpoints: {
    createSession: createAuthEndpoint(
      { method: "POST", metadata: { SERVER_ONLY: true }, body: Schema.toStandardSchemaV1(NewSession) },
      // @effect-diagnostics-next-line asyncFunction:off -- Better Auth's endpoints are async functions.
      async (endpoint) => {
        const { internalAdapter } = endpoint.context
        const { userId, login } = endpoint.body
        const user = await internalAdapter.findUserById(userId)

        if (user === null) {
          throw new Error(`No user ${userId}`)
        }

        const session = await internalAdapter.createSession(userId, false, { login })
        await setSessionCookie(endpoint, { session, user })

        return endpoint.json(null)
      },
    ),
    // Better Auth's `signOut` answers that it worked even when the session could not be deleted.
    deleteSession: createAuthEndpoint(
      { method: "POST", metadata: { SERVER_ONLY: true }, requireHeaders: true },
      // @effect-diagnostics-next-line asyncFunction:off -- Better Auth's endpoints are async functions.
      async (endpoint) => {
        const { authCookies, internalAdapter, secret } = endpoint.context
        const token = await endpoint.getSignedCookie(authCookies.sessionToken.name, secret)

        if (token !== null && token !== false) {
          await internalAdapter.deleteSession(token)
        }

        deleteSessionCookie(endpoint)

        return endpoint.json(null)
      },
    ),
  },
} satisfies BetterAuthPlugin

const SessionSecret = Schema.RedactedFromValue(Schema.String.check(Schema.isMinLength(32)))

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const db = yield* Db
  const secret = yield* Config.schema(SessionSecret, "SESSION_SECRET")

  const auth = betterAuth({
    database: yield* EffectSqlAdapter.make(),
    baseURL: yield* Config.String("BASE_URL"),
    secret: Redacted.value(secret),
    telemetry: { enabled: false },
    session: {
      expiresIn: Duration.toSeconds("7 days"),
      disableSessionRefresh: true,
      // Better Auth would write a `defaultValue` over the login.
      additionalFields: { login: { type: "json", required: true, input: false } },
    },
    advanced: {
      // `__Host-`: unlike Better Auth's own `__Secure-`, no other subdomain can set it.
      useSecureCookies: false,
      cookies: { session_token: { name: "__Host-session" } },
      defaultCookieAttributes: { secure: true },
      ipAddress: { disableIpTracking: true },
    },
    plugins: [sessionPlugin],
  })

  const { use } = EffectSqlAdapter.bind(auth)

  const callBetterAuth = Effect.fnUntraced(function* <A>(
    call: (api: typeof auth.api, headers: Headers) => Promise<A>,
  ) {
    const request = yield* HttpServerRequest.HttpServerRequest

    return yield* use((api) => call(api, new Headers(request.headers))).pipe(
      // oxlint-disable-next-line anti-slop/no-reprovide-ambient-service -- the adapter asks each call for the client it was made with; callers of `SessionService` have no use for it.
      Effect.provideService(SqlClient.SqlClient, sql),
      Effect.orDie,
    )
  })

  const changeSession = Effect.fnUntraced(function* (
    call: (api: typeof auth.api, headers: Headers) => Promise<{ readonly headers: Headers }>,
  ) {
    const { headers } = yield* callBetterAuth(call)
    const cookies = Cookies.fromSetCookie(headers.getSetCookie())

    yield* HttpEffect.appendPreResponseHandler((_, response) =>
      response.pipe(HttpServerResponse.mergeCookies(cookies), Effect.succeed),
    )
  })

  const end = changeSession((api, headers) => api.deleteSession({ headers, returnHeaders: true })).pipe(
    Effect.withSpan("SessionService.end"),
  )

  /** Better Auth deletes one only when its browser comes back. */
  const deleteExpiredSessions = Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate
    yield* db.delete(sessionTable).where(lt(sessionTable.expiresAt, now))
  }).pipe(Effect.orDie)

  return SessionService.of({
    create: Effect.fn("SessionService.create")(function* ({ userId, login }) {
      const body = { userId, login: yield* Effect.orDie(Schema.encodeEffect(Login)(login)) }
      yield* end
      yield* deleteExpiredSessions
      yield* changeSession((api, headers) => api.createSession({ headers, body, returnHeaders: true }))
    }),
    // A session that does not fit the schema any more, as after a deploy, counts as none.
    current: callBetterAuth((api, headers) => api.getSession({ headers })).pipe(
      Effect.map(Schema.decodeUnknownOption(FoundSession)),
      Effect.map(Option.map(({ user, session }) => ({ user, login: session.login }))),
      Effect.withSpan("SessionService.current"),
    ),
    end,
    endOthers: changeSession((api, headers) =>
      api.revokeOtherSessions({ headers, returnHeaders: true }),
    ).pipe(Effect.withSpan("SessionService.endOthers")),
  })
})

export const BetterAuthSessionServiceLayerNoDeps = Layer.effect(SessionService, make)

export const BetterAuthSessionServiceLayer = BetterAuthSessionServiceLayerNoDeps.pipe(Layer.provide(DbLayer))
