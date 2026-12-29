import { NodeHttpServer } from "@effect/platform-node"
import { assert, it } from "@effect/vitest"
import {
  Array,
  ConfigProvider,
  Context,
  Effect,
  Layer,
  Number,
  Option,
  Ref,
  Schema,
  type Scope,
  String,
} from "effect"
import { SecureRandom } from "effect/crypto"
import {
  type Cookies,
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpEffect,
  HttpRouter,
} from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { Persistence, RateLimiter } from "effect/persistence"
import { RpcClient, RpcSerialization, RpcServer } from "effect/rpc"
import { Api, AppLogin, AuthLayer, RoutesLayer } from "../examples/app-login.ts"
import { AppSessions, AppSessionsLayer, type User, Users } from "../examples/app-sessions.ts"
import { EmailLogin } from "../examples/email-login.ts"
import { AuthenticatorCode, Authenticators } from "../examples/authenticator-login.ts"
import { CodeInvalidError } from "../examples/code-invalid-error.ts"
import { LoginEmails } from "../examples/email-login.ts"
import { LoginCode } from "../examples/login-code.ts"
import * as AuthFlow from "../src/AuthFlow.ts"
import { HashedRateLimiterStoreLayer } from "../src/hashed-rate-limiter-store.ts"
import { SessionStore } from "../src/AuthSessions.ts"
import { Linear } from "../examples/linear-login.ts"
import { EmailAddress } from "../src/login.ts"
import { MemorySessionStoreLayer } from "./memory-session-store.ts"
import { LoginTexts, SmsLogin, SmsLoginLayer, SmsPolicy, SmsPolicyLayer } from "../examples/sms-login.ts"

const baseUrl = "https://app.test"

export const anna = EmailAddress.make("anna@example.com")

export const bob = EmailAddress.make("bob@example.com")

export const eve = EmailAddress.make("eve@other.test")

export const wrongCode = LoginCode.make("00000000")

export const authenticatorCode = AuthenticatorCode.make("123456")

export const wrongAuthenticatorCode = AuthenticatorCode.make("000000")

/** What a test can see of the world around the app. */
export class World extends Context.Service<World>()("@repo/auth-kit/test/app/World", {
  make: Effect.gen(function* () {
    return {
      broken: yield* Ref.make<"nothing" | "limiter" | "store" | "store-after-session">("nothing"),
      sessions: yield* Ref.make(0),
      codes: yield* Ref.make<ReadonlyArray<LoginCode>>([]),
      linearCalls: yield* Ref.make(0),
      stored: yield* Ref.make<ReadonlyArray<string>>([]),
      users: yield* Ref.make<ReadonlyArray<User>>([]),
    }
  }),
}) {}

const LoginEmailsLayer = Layer.effect(
  LoginEmails,
  Effect.gen(function* () {
    const { codes } = yield* World

    return {
      sendCode: (_, code) => Ref.update(codes, Array.append(code)),
    }
  }),
)

const LoginTextsLayer = Layer.effect(
  LoginTexts,
  Effect.gen(function* () {
    const { codes } = yield* World

    return {
      sendCode: (_, code) => Ref.update(codes, Array.append(code)),
    }
  }),
)

const LinearLayer = Layer.effect(
  Linear,
  Effect.gen(function* () {
    const { linearCalls } = yield* World

    return {
      loginUrl: (state) => `https://linear.test/authorize?state=${state}`,
      findUser: Effect.fnUntraced(function* (code) {
        yield* Ref.update(linearCalls, Number.increment)

        switch (code) {
          case "anna":
            return { email: anna, workspaceId: "our-workspace" }
          case "anna-capital":
            return { email: EmailAddress.make("Anna@example.com"), workspaceId: "our-workspace" }
          case "anna-elsewhere":
            return { email: anna, workspaceId: "other-workspace" }
          default:
            return yield* CodeInvalidError.make({})
        }
      }),
    }
  }),
)

const AuthenticatorsLayer = Layer.succeed(Authenticators, {
  isEnabled: (email) => Effect.succeed(email === anna),
  acceptsCode: (_, code) => Effect.succeed(code === authenticatorCode),
})

const UsersLayer = Layer.effect(
  Users,
  Effect.gen(function* () {
    const { users } = yield* World
    const find = (isWanted: (user: User) => boolean) => Effect.map(Ref.get(users), Array.findFirst(isWanted))

    return {
      findById: (id) => find((user) => user.id === id),
      findByEmail: (email) => find((user) => user.email === email),
      findOrCreate: Effect.fnUntraced(function* (email) {
        const existing = yield* find((user) => user.email === email)

        if (Option.isSome(existing)) {
          return existing.value
        }

        const user: User = { id: `user of ${email}`, email, role: "admin", tenant: "acme" }
        yield* Ref.update(users, Array.append(user))

        return user
      }),
    }
  }),
)

/** The bytes as text: a secret inside them would not show in the Base64 that the store gets. */
const StoredEntry = Schema.Struct({ value: Schema.StringFromBase64 })

const PersistenceLayer = Persistence.layer.pipe(
  Layer.provide(
    Layer.effect(
      Persistence.BackingPersistence,
      Effect.gen(function* () {
        const { stored, broken } = yield* World
        const memory = yield* Persistence.BackingPersistence

        return {
          make: (storeId) =>
            Effect.map(memory.make(storeId), (store) => ({
              ...store,
              get: (key) =>
                Ref.get(broken).pipe(
                  Effect.flatMap((part) =>
                    part === "store" ? Effect.die(new Error("no store")) : store.get(key),
                  ),
                ),
              set: Effect.fnUntraced(function* (key, value, ttl) {
                const entry = yield* Effect.orDie(Schema.decodeUnknownEffect(StoredEntry)(value))
                yield* Ref.update(stored, Array.appendAll([key, entry.value]))
                yield* store.set(key, value, ttl)
              }),
            })),
        }
      }),
    ),
  ),
  Layer.provide(Persistence.layerBackingMemory),
)

const RateLimiterLayer = RateLimiter.layer.pipe(
  Layer.provide(HashedRateLimiterStoreLayer),
  Layer.provide(
    Layer.effect(
      RateLimiter.RateLimiterStore,
      Effect.gen(function* () {
        const { stored, broken } = yield* World
        const memory = yield* RateLimiter.RateLimiterStore

        return {
          ...memory,
          fixedWindow: (options) =>
            Ref.update(stored, Array.append(options.key)).pipe(
              Effect.andThen(Ref.get(broken)),
              Effect.flatMap((part) =>
                part === "limiter" ? Effect.die(new Error("no limiter")) : memory.fixedWindow(options),
              ),
            ),
        }
      }),
    ),
  ),
  Layer.provide(RateLimiter.layerStoreMemory),
)

const CountedSessionStoreLayer = Layer.effect(
  SessionStore,
  Effect.gen(function* () {
    const { sessions, broken } = yield* World
    const store = yield* SessionStore

    return {
      ...store,
      create: (session) =>
        Effect.andThen(Ref.update(sessions, Number.increment), store.create(session)).pipe(
          Effect.andThen(Ref.update(broken, (part) => (part === "store-after-session" ? "store" : part))),
        ),
    }
  }),
).pipe(Layer.provide(MemorySessionStoreLayer))

export class AdminLogin extends AuthFlow.Service<AdminLogin>()("AdminLogin", {
  methods: [EmailLogin, SmsLogin],
  policies: [SmsPolicy],
}) {}

const AdminLoginLayer = AuthFlow.layer(AdminLogin, {
  onSuccess: Effect.fnUntraced(function* (login) {
    const users = yield* Users
    const sessions = yield* AppSessions
    const user = yield* users.findOrCreate(login.email)
    yield* sessions.create({ userId: user.id, login })
  }),
}).pipe(Layer.provide(AppSessionsLayer))

const Routes = Layer.mergeAll(
  RoutesLayer,
  RpcServer.layerHttp({ group: AdminLogin.rpcs, path: "/admin-rpc", protocol: "http" }).pipe(
    Layer.provide(AuthFlow.layerRpc(AdminLogin)),
    Layer.provide([AuthLayer, AdminLoginLayer, SmsLoginLayer, SmsPolicyLayer]),
    Layer.provide(LoginTextsLayer),
  ),
  RpcServer.layerHttp({ group: AppLogin.rpcs, path: "/rpc", protocol: "http" }).pipe(
    Layer.provide(AuthFlow.layerRpc(AppLogin)),
    Layer.provide(AuthLayer),
  ),
).pipe(
  Layer.provide([LoginEmailsLayer, LinearLayer, AuthenticatorsLayer, UsersLayer]),
  Layer.provide([CountedSessionStoreLayer, PersistenceLayer, RateLimiterLayer]),
  Layer.provide([SecureRandom.layerWebCrypto, RpcSerialization.layerJson]),
)

const AppFetchLayer = Layer.effect(
  FetchHttpClient.Fetch,
  Effect.gen(function* () {
    const app = yield* HttpRouter.toHttpEffect(Routes)
    const context = yield* Effect.context()
    const answer = HttpEffect.toWebHandlerWith<never, Effect.Services<typeof app>>(context)(app)

    return (input, init) => answer(new Request(input, init))
  }),
).pipe(
  Layer.provide([
    NodeHttpServer.layerHttpServices,
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        LOGIN_EMAIL_DOMAINS: "Example.com, example.org",
        LOGIN_LINEAR_WORKSPACE_ID: "our-workspace",
      }),
    ),
  ]),
)

const AppLayer = Layer.mergeAll(AppFetchLayer, FetchHttpClient.layer).pipe(
  Layer.provideMerge(Layer.effect(World, World.make)),
)

const HttpApiLogin = AuthFlow.layerHttpApiClient(AppLogin).pipe(
  Layer.provide(
    Layer.effect(
      HttpClient.HttpClient,
      HttpClient.HttpClient.pipe(Effect.map(HttpClient.mapRequest(HttpClientRequest.prependUrl(baseUrl)))),
    ),
  ),
)

const RpcLogin = AuthFlow.layerRpcClient(AppLogin).pipe(
  Layer.provide(RpcClient.layerProtocolHttp({ url: `${baseUrl}/rpc` })),
  Layer.provide(RpcSerialization.layerJson),
)

const AdminRpcLogin = AuthFlow.layerRpcClient(AdminLogin).pipe(
  Layer.provide(RpcClient.layerProtocolHttp({ url: `${baseUrl}/admin-rpc` })),
  Layer.provide(RpcSerialization.layerJson),
)

/** Each browser has its own cookies. */
export const openBrowser = Effect.fnUntraced(function* (transport: "HttpApi" | "RPC" = "HttpApi") {
  const cookies = yield* Ref.make<ReadonlyArray<Cookies.Cookie>>([])

  const httpClient = yield* HttpClient.HttpClient
  const client = HttpClient.withCookiesRef(httpClient, cookies)

  const context = yield* Layer.build(
    (transport === "RPC" ? RpcLogin : HttpApiLogin).pipe(
      Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
    ),
  )

  const adminContext = yield* Layer.build(
    AdminRpcLogin.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, client))),
  )

  const { account } = yield* HttpApiClient.makeWith(Api, { httpClient: client, baseUrl })

  return {
    login: Context.get(context, AppLogin),
    admin: Context.get(adminContext, AdminLogin),
    account,
    client,
    cookies,
  }
})

export const lastCode = Effect.gen(function* () {
  const { codes } = yield* World

  const sent = yield* Ref.get(codes)

  return yield* Effect.fromOption(Array.last(sent))
})

export const confirmEmail = Effect.fnUntraced(function* (login: AppLogin["Service"], email: EmailAddress) {
  yield* login.Email.start({ email })
  const code = yield* lastCode
  yield* login.Email.confirm({ code })
})

export const linearState = (url: string) => String.replace(url, /^.*state=/, "")

export const failsWith = Effect.fnUntraced(function* <A, E, R>(effect: Effect.Effect<A, E, R>, error: E) {
  const actual = yield* Effect.flip(effect)
  assert.deepStrictEqual(actual, error)
})

/** Every test has its own app, and its own world around it. */
export const withApp = Effect.fnUntraced(function* <E>(
  test: Effect.Effect<void, E, HttpClient.HttpClient | World | Scope.Scope>,
) {
  const app = yield* Layer.build(AppLayer)
  yield* test.pipe(Effect.provideContext(app))
})

export const appTest = <E>(name: string, test: Parameters<typeof withApp<E>>[0]) =>
  it.effect(name, () => withApp(test))
