import { Array, Context, DateTime, Duration, Effect, Exit, Layer, Option, Result, Schema } from "effect"
import { Aead, Digest, Kdf, SecureRandom } from "effect/crypto"
import { Hex } from "effect/encoding"
import { HttpEffect, HttpServerRequest, HttpServerResponse } from "effect/http"
import { IpNetwork, NetAddress } from "effect/net"
import { Persistable, Persistence, RateLimiter } from "effect/persistence"
import { LOGIN_STARTS } from "./limits.ts"
import { type Confirmation, Login, LoginIdentity } from "./login.ts"
import { LoginExpiredError, TooManyTriesError } from "./login-error.ts"

type Tries = { readonly limit: number; readonly window: Duration.Input }

const LOGIN_DURATION = Duration.minutes(15)

const COOKIE_NAME = "__Host-login"

const cookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const

const encryption = Aead.aes256Gcm

const encryptionPurpose = new TextEncoder().encode("@repo/auth-kit/pending-login")

/** A login that has started and has no session yet. `login` is there once a method has confirmed who it is. */
const PendingLogin = Schema.Struct({
  challenge: Schema.Option(Schema.Struct({ method: Schema.String, value: Schema.Json })),
  login: Schema.Option(Login),
})

type PendingLogin = typeof PendingLogin.Type

const PendingLoginJson = PendingLogin.pipe(Schema.toCodecJson, Schema.fromJsonString)

class EncryptedLogin extends Persistable.Class<{ payload: { readonly storageKey: string } }>()(
  "EncryptedLogin",
  { primaryKey: ({ storageKey }) => storageKey, success: Schema.Uint8Array },
) {}

const isSameIdentity = Schema.toEquivalence(LoginIdentity)

const IdentityJson = LoginIdentity.pipe(Schema.toCodecJson, Schema.fromJsonString)

const loginOf = (identity: LoginIdentity, confirmations: Login["confirmations"]) =>
  Login.make({ ...identity, confirmations })

/** Ends the login as a whole: without its first confirmation, a second factor would be left alone. */
const isRecent = ({ confirmations }: Login, now: DateTime.Utc) => {
  const oldest = DateTime.subtractDuration(now, LOGIN_DURATION)

  return Array.every(confirmations, ({ at }) => DateTime.isGreaterThan(at, oldest))
}

/** One person has a whole /64 of IPv6 addresses. */
const networkOf = (address: string) =>
  NetAddress.ipFromString(address).pipe(
    Result.flatMap((ip) => IpNetwork.fromAddress(ip, NetAddress.isIpv4Address(ip) ? 32 : 64)),
    Result.match({ onSuccess: IpNetwork.format, onFailure: () => address }),
  )

const setLoginCookie = (id: string) =>
  HttpEffect.appendPreResponseHandler((_, response) =>
    HttpServerResponse.setCookie(response, COOKIE_NAME, id, {
      ...cookieOptions,
      maxAge: LOGIN_DURATION,
    }).pipe(Effect.orDie),
  )

const loginExpired = () => LoginExpiredError.make({})

const isRateLimiterError = Schema.is(RateLimiter.RateLimiterError)

const isRateLimitExceeded = Schema.is(RateLimiter.RateLimitExceeded)

export const tooManyTries = <A, E, R>(effect: Effect.Effect<A, E | RateLimiter.RateLimiterError, R>) =>
  Effect.catchIf(effect, isRateLimiterError, (error) =>
    isRateLimitExceeded(error.reason)
      ? Effect.fail(TooManyTriesError.make({ retryAfter: error.reason.retryAfter }))
      : Effect.die(error),
  )

/** A deploy may have changed the schema. Its own error would show the value, and so the code. */
export const decodeSaved = <A, I>(schema: Schema.Codec<A, I>, saved: I) =>
  Effect.fromOption(Schema.decodeOption(schema)(saved), loginExpired)

/** @effect-expect-leaking HttpServerRequest */
export class PendingLogins extends Context.Service<PendingLogins>()(
  "@repo/auth-kit/pending-logins/PendingLogins",
  {
    make: Effect.gen(function* () {
      const digest = yield* Digest.Digest
      const kdf = yield* Kdf.Kdf
      const aead = yield* Aead.Aead
      const secureRandom = yield* SecureRandom.SecureRandom
      const rateLimiter = yield* RateLimiter.RateLimiter
      const persistence = yield* Persistence.Persistence
      const store = yield* persistence.make({ storeId: "login", timeToLive: () => LOGIN_DURATION })

      /** Not in a database transaction: one that fails would give the try back. */
      const takeTry = (name: string, subject: string, tries: Tries) =>
        rateLimiter.consume({ ...tries, key: `login/${name}/${subject}` }).pipe(tooManyTries, Effect.asVoid)

      const sha256 = (text: string) => digest.digestHex(Digest.sha256, new TextEncoder().encode(text))

      // Only the browser has the id: the store holds its hash, and a value that only the id decrypts.
      const keysOf = Effect.fnUntraced(function* (id: string) {
        const secret = new TextEncoder().encode(id)

        const keyBytes = yield* kdf.derive(Kdf.hkdfSha256, secret, {
          salt: new Uint8Array(),
          info: encryptionPurpose,
          length: encryption.keyLength,
        })

        const storageKey = yield* sha256(id)
        const encryptionKey = yield* Aead.key(encryption, keyBytes)

        return { id, entry: new EncryptedLogin({ storageKey }), encryptionKey }
      }, Effect.orDie)

      type Keys = Effect.Success<ReturnType<typeof keysOf>>

      const save = Effect.fnUntraced(function* ({ entry, encryptionKey }: Keys, pending: PendingLogin) {
        const text = yield* Schema.encodeEffect(PendingLoginJson)(pending)
        const nonce = yield* secureRandom.randomBytes(encryption.nonceLength)
        const ciphertext = yield* aead.encrypt(encryptionKey, new TextEncoder().encode(text), { nonce })

        yield* store.set(entry, Exit.succeed(Uint8Array.from([...nonce, ...ciphertext])))
      }, Effect.orDie)

      const remove = ({ entry }: Keys) => Effect.orDie(store.remove(entry))

      const find = Effect.gen(function* () {
        const { cookies } = yield* HttpServerRequest.HttpServerRequest
        const keys = yield* keysOf(cookies[COOKIE_NAME] ?? "")
        const stored = yield* Effect.orDie(store.get(keys.entry))

        if (stored === undefined) {
          return yield* LoginExpiredError.make({})
        }

        const bytes = yield* stored

        const text = yield* Effect.orDie(
          aead.decrypt(keys.encryptionKey, bytes.slice(encryption.nonceLength), {
            nonce: bytes.slice(0, encryption.nonceLength),
          }),
        )

        const pending = yield* decodeSaved(PendingLoginJson, new TextDecoder().decode(text))
        const now = yield* DateTime.now

        return {
          keys,
          challenge: pending.challenge,
          login: Option.filter(pending.login, (login) => isRecent(login, now)),
        }
      })

      return {
        /** Who the earlier steps of this browser's login have confirmed. */
        current: Effect.gen(function* () {
          const { login } = yield* find

          return yield* Effect.fromOption(login, loginExpired)
        }).pipe(Effect.withSpan("PendingLogins.current")),

        takeStart: Effect.gen(function* () {
          const { remoteAddress } = yield* HttpServerRequest.HttpServerRequest
          const network = Option.match(remoteAddress, { onNone: () => "unknown", onSome: networkOf })

          yield* takeTry("start", network, LOGIN_STARTS)
        }).pipe(Effect.withSpan("PendingLogins.takeStart")),

        saveChallenge: Effect.fn("PendingLogins.saveChallenge")(function* (
          method: string,
          value: Schema.Json,
        ) {
          const earlier = yield* Effect.option(find)
          const bytes = yield* secureRandom.randomBytes(32)
          const id = Hex.encode(bytes)
          const keys = yield* keysOf(id)

          yield* save(keys, {
            challenge: Option.some({ method, value }),
            login: Option.flatMap(earlier, ({ login }) => login),
          })

          if (Option.isSome(earlier)) {
            yield* remove(earlier.value.keys)
          }

          yield* setLoginCookie(id)
        }),

        findChallenge: Effect.fn("PendingLogins.findChallenge")(function* (method: string) {
          const { challenge } = yield* find

          const { value } = yield* Effect.fromOption(
            Option.filter(challenge, (saved) => saved.method === method),
            loginExpired,
          )

          return value
        }),

        takeTryOfLogin: Effect.fn("PendingLogins.takeTryOfLogin")(function* (method: string, tries: Tries) {
          const { keys } = yield* find

          yield* takeTry(method, keys.entry.storageKey, tries)
        }),

        takeTryOfIdentity: Effect.fn("PendingLogins.takeTryOfIdentity")(function* (
          name: string,
          identity: LoginIdentity,
          tries: Tries,
        ) {
          const text = yield* Effect.orDie(Schema.encodeEffect(IdentityJson)(identity))
          yield* takeTry(name, text, tries)
        }),

        /** Lets one of several parallel requests through. */
        claim: Effect.fn("PendingLogins.claim")(function* (name: string) {
          const { keys } = yield* find

          yield* takeTry(`${name}/once`, keys.entry.storageKey, { limit: 1, window: LOGIN_DURATION }).pipe(
            Effect.mapError(loginExpired),
          )
        }),

        /** Keeps what other methods have confirmed about the same identity, and drops it for another one. */
        addConfirmation: Effect.fn("PendingLogins.addConfirmation")(function* (
          identity: LoginIdentity,
          { method, details }: Pick<typeof Confirmation.Type, "method" | "details">,
        ) {
          const { keys, login: earlier } = yield* find

          const kept = Option.match(earlier, {
            onNone: () => [],
            onSome: (login) =>
              isSameIdentity(login, identity)
                ? Array.filter(login.confirmations, (confirmation) => confirmation.method !== method)
                : [],
          })

          const at = yield* DateTime.now
          const login = loginOf(identity, [...kept, { method, at, details }])

          yield* save(keys, { challenge: Option.none(), login: Option.some(login) })
          yield* setLoginCookie(keys.id)

          return login
        }),

        complete: Effect.fn("PendingLogins.complete")(function* () {
          const { keys } = yield* find
          yield* remove(keys)

          yield* HttpEffect.appendPreResponseHandler((_, response) =>
            HttpServerResponse.expireCookie(response, COOKIE_NAME, cookieOptions).pipe(Effect.orDie),
          )
        }),
      }
    }),
  },
) {}

export const PendingLoginsLayerNoDeps = Layer.effect(PendingLogins, PendingLogins.make)

export const PendingLoginsLayer = PendingLoginsLayerNoDeps.pipe(
  Layer.provide([Digest.layerWebCrypto, Kdf.layerWebCrypto, Aead.layerWebCrypto]),
  Layer.provide(SecureRandom.layerWebCrypto),
)
