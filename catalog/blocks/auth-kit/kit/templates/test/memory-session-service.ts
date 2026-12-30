import { Array, Effect, Layer, Option, Ref } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpServerRequest } from "effect/http"
import { HttpApiBuilder, HttpApiSecurity } from "effect/http-api"
import { SessionService, UserService } from "../examples/session-service.ts"
import type { Login } from "../src/login.ts"

type Session = { readonly id: string; readonly userId: string; readonly login: Login }

const SessionCookie = HttpApiSecurity.apiKey({ in: "cookie", key: "__Host-session" })

export const MemorySessionServiceLayer = Layer.effect(
  SessionService,
  Effect.gen(function* () {
    const users = yield* UserService
    const secureRandom = yield* SecureRandom.SecureRandom
    const sessions = yield* Ref.make<ReadonlyArray<Session>>([])

    const find = Effect.gen(function* () {
      const { cookies } = yield* HttpServerRequest.HttpServerRequest
      const all = yield* Ref.get(sessions)

      return Array.findFirst(all, ({ id }) => id === cookies[SessionCookie.key])
    })

    const keep = (isKept: (session: Session, current: Session) => boolean) =>
      Effect.flatMap(
        find,
        Option.match({
          onNone: () => Effect.void,
          onSome: (current) =>
            Ref.update(
              sessions,
              Array.filter((session) => isKept(session, current)),
            ),
        }),
      )

    const end = keep((session, current) => session.id !== current.id)

    return {
      create: Effect.fnUntraced(function* (session) {
        yield* end
        const id = yield* secureRandom.uuidV4()
        yield* Ref.update(sessions, Array.append({ id, ...session }))
        yield* HttpApiBuilder.securitySetCookie(SessionCookie, id, { sameSite: "lax", path: "/" })
      }),
      current: Effect.gen(function* () {
        const { userId, login } = yield* Effect.flatMap(find, Effect.fromOption)
        const user = yield* Effect.flatMap(users.findById(userId), Effect.fromOption)

        return { user, login }
      }).pipe(Effect.option),
      end,
      endOthers: keep((session, current) => session.userId !== current.userId || session.id === current.id),
    }
  }),
).pipe(Layer.provide(SecureRandom.layerWebCrypto))
