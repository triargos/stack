import { Array, Effect, Layer, Option, Ref, type Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpEffect, HttpServerRequest, HttpServerResponse } from "effect/http"
import { SessionStore } from "../src/auth-sessions.ts"

type Session = { readonly id: string; readonly userId: string; readonly login: Schema.Json }

const COOKIE_NAME = "__Host-session"

const cookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const

export const MemorySessionStoreLayer = Layer.effect(
  SessionStore,
  Effect.gen(function* () {
    const secureRandom = yield* SecureRandom.SecureRandom
    const sessions = yield* Ref.make<ReadonlyArray<Session>>([])

    const find = Effect.gen(function* () {
      const { cookies } = yield* HttpServerRequest.HttpServerRequest

      const all = yield* Ref.get(sessions)

      return Array.findFirst(all, ({ id }) => id === cookies[COOKIE_NAME])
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

    return {
      create: Effect.fnUntraced(function* (session) {
        const id = yield* secureRandom.uuidV4()
        yield* Ref.update(sessions, Array.append({ id, ...session }))

        yield* HttpEffect.appendPreResponseHandler((_, response) =>
          HttpServerResponse.setCookie(response, COOKIE_NAME, id, cookieOptions).pipe(Effect.orDie),
        )
      }),
      find,
      delete: keep((session, current) => session.id !== current.id),
      deleteOthers: keep(
        (session, current) => session.userId !== current.userId || session.id === current.id,
      ),
    }
  }),
).pipe(Layer.provide(SecureRandom.layerWebCrypto))
