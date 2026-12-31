import { NodeHttpServer } from "@effect/platform-node"
import { assert, it } from "@effect/vitest"
import {
  Array,
  ConfigProvider,
  Context,
  DateTime,
  Effect,
  Formatter,
  Layer,
  Match,
  Number,
  Option,
  Ref,
  Schema,
  type Scope,
  String,
  Struct,
} from "effect"
import { SecureRandom } from "effect/crypto"
import {
  type Cookies,
  FetchHttpClient,
  HttpClient,
  HttpEffect,
  HttpRouter,
  HttpServerRequest,
} from "effect/http"
import { HttpApi, HttpApiBuilder, HttpApiClient } from "effect/http-api"
import { RateLimiter } from "effect/persistence"
import { Api, AuthLayer, RoutesLayer } from "../examples/login-service.ts"
import { SessionService, type User, UserService } from "../examples/session-service.ts"
import { EmailLogin, EmailService } from "../examples/email-login.ts"
import {
  AuthenticatorCode,
  AuthenticatorLogin,
  AuthenticatorService,
} from "../examples/authenticator-login.ts"
import { CodeInvalidError } from "../examples/code-invalid-error.ts"
import { LoginCode } from "../examples/login-code.ts"
import * as AuthFlow from "../src/auth-flow.ts"
import * as AuthMethod from "../src/auth-method.ts"
import { LinearService } from "../examples/linear-login.ts"
import { EmailAddress } from "../src/login.ts"
import { LoginProcessRepository } from "../src/login-process.ts"
import { MemoryLoginProcessRepositoryLayer } from "./memory-login-process-repository.ts"
import { MemorySessionServiceLayer } from "./memory-session-service.ts"

const baseUrl = "https://app.test"

const accessToken = "only-linear-knows"

export const anna = EmailAddress.make("anna@example.com")

export const bob = EmailAddress.make("bob@example.com")

export const eve = EmailAddress.make("eve@other.test")

export const wrongCode = LoginCode.make("00000000")

export const authenticatorCode = AuthenticatorCode.make("123456")

export const wrongAuthenticatorCode = AuthenticatorCode.make("000000")

export class World extends Context.Service<World>()("@repo/auth-kit/test/app/World", {
  make: Effect.gen(function* () {
    return {
      isStoreBroken: yield* Ref.make(false),
      sessions: yield* Ref.make(0),
      codes: yield* Ref.make<ReadonlyArray<LoginCode>>([]),
      linearCalls: yield* Ref.make(0),
      stored: yield* Ref.make<ReadonlyArray<string>>([]),
      users: yield* Ref.make<ReadonlyArray<User>>([]),
    }
  }),
}) {}

const codeSender = World.useSync(({ codes }) => ({
  sendCode: (_: EmailAddress, code: LoginCode) => Ref.update(codes, Array.append(code)),
}))

const EmailServiceLayer = Layer.effect(EmailService, codeSender)

const LinearServiceLayer = Layer.effect(
  LinearService,
  Effect.gen(function* () {
    const { linearCalls } = yield* World

    return {
      loginUrl: (state) => `https://linear.test/authorize?state=${state}`,
      findUser: Effect.fnUntraced(function* (code) {
        yield* Ref.update(linearCalls, Number.increment)

        return yield* Match.value(code).pipe(
          Match.when("anna", () =>
            Effect.succeed(Struct.assign({ email: anna, workspaceId: "our-workspace" }, { accessToken })),
          ),
          Match.when("anna-elsewhere", () => Effect.succeed({ email: anna, workspaceId: "other-workspace" })),
          Match.orElse(() => CodeInvalidError.make({})),
        )
      }),
    }
  }),
)

const AuthenticatorServiceLayer = Layer.succeed(AuthenticatorService, {
  isEnabled: (email) => Effect.succeed(email === anna),
  acceptsCode: (_, code) => Effect.succeed(code === authenticatorCode),
})

const UserServiceLayer = Layer.effect(
  UserService,
  Effect.gen(function* () {
    const { users } = yield* World
    const find = (isWanted: (user: User) => boolean) => Effect.map(Ref.get(users), Array.findFirst(isWanted))

    return {
      findById: (id) => find((user) => user.id === id),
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

const LoginProcessRepositoryLayer = Layer.effect(
  LoginProcessRepository,
  Effect.gen(function* () {
    const { stored, isStoreBroken } = yield* World
    const memory = yield* LoginProcessRepository

    return LoginProcessRepository.of({
      createLoginProcess: (loginProcess) =>
        Effect.andThen(
          Ref.update(stored, Array.append(loginProcess.id)),
          memory.createLoginProcess(loginProcess),
        ),
      findLoginProcess: (loginProcessId) => memory.findLoginProcess(loginProcessId),
      appendLoginStep: Effect.fnUntraced(function* (loginProcessId, step) {
        yield* Ref.update(stored, Array.append(Formatter.format(step)))
        const isBroken = yield* Ref.get(isStoreBroken)

        return yield* isBroken
          ? Effect.die(new Error("no store"))
          : memory.appendLoginStep(loginProcessId, step)
      }),
    })
  }),
).pipe(Layer.provide(MemoryLoginProcessRepositoryLayer))

const RateLimiterLayer = RateLimiter.layer.pipe(Layer.provide(RateLimiter.layerStoreMemory))

const CountedSessionServiceLayer = Layer.effect(
  SessionService,
  Effect.gen(function* () {
    const { sessions } = yield* World
    const store = yield* SessionService

    return {
      ...store,
      create: (session) => Effect.andThen(Ref.update(sessions, Number.increment), store.create(session)),
    }
  }),
).pipe(Layer.provide(MemorySessionServiceLayer))

const CarelessLogin = AuthMethod.make("Careless", {
  start: { payload: Schema.Struct({ email: EmailAddress }) },
  confirm: { payload: Schema.Struct({}) },
})

const CarelessLoginLayer = AuthMethod.layer(
  CarelessLogin,
  Schema.Struct({ email: EmailAddress, startedAt: Schema.DateTimeUtc }),
  Effect.succeed({
    start: ({ email }) => Effect.map(DateTime.now, (startedAt) => ({ challenge: { email, startedAt } })),
    confirm: (_, { email }) => Effect.succeed(Struct.assign({ email }, { accessToken })),
  }),
)

export class AdminLoginService extends AuthFlow.Service<AdminLoginService>()("AdminLoginService", {
  methods: [EmailLogin, AuthenticatorLogin, CarelessLogin],
  policies: [],
}) {}

const AdminLoginServiceLayer = Layer.effect(
  AdminLoginService,
  Effect.gen(function* () {
    const users = yield* UserService
    const sessions = yield* SessionService

    return {
      onSuccess: Effect.fnUntraced(function* (login) {
        const user = yield* users.findOrCreate(login.email)
        yield* sessions.create({ userId: user.id, login })
      }),
    }
  }),
)

const AdminApi = HttpApi.make("admin")
  .add(...AdminLoginService.groups)
  .prefix("/admin")

const Routes = Layer.mergeAll(
  RoutesLayer,
  HttpApiBuilder.layer(AdminApi).pipe(
    Layer.provide(AuthFlow.layerHttpApi(AdminLoginService, AdminApi)),
    Layer.provide([AuthLayer, AdminLoginServiceLayer, CarelessLoginLayer]),
  ),
).pipe(
  Layer.provide([CountedSessionServiceLayer, LoginProcessRepositoryLayer, RateLimiterLayer]),
  Layer.provide([EmailServiceLayer, LinearServiceLayer, AuthenticatorServiceLayer, UserServiceLayer]),
  Layer.provide(SecureRandom.layerWebCrypto),
)

const AppFetchLayer = Layer.effect(
  FetchHttpClient.Fetch,
  Effect.gen(function* () {
    const app = yield* HttpRouter.toHttpEffect(Routes)
    const context = yield* Effect.context()

    const fromAddress = Effect.updateService(app, HttpServerRequest.HttpServerRequest, (request) =>
      request.modify({ remoteAddress: Option.fromUndefinedOr(request.headers["x-test-address"]) }),
    )

    const answer = HttpEffect.toWebHandlerWith<never, Effect.Services<typeof app>>(context)(fromAddress)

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

export const openBrowser = Effect.fnUntraced(function* () {
  const cookies = yield* Ref.make<ReadonlyArray<Cookies.Cookie>>([])
  const client = yield* Effect.map(HttpClient.HttpClient, HttpClient.withCookiesRef(cookies))

  const api = yield* HttpApiClient.makeWith(Api, { httpClient: client, baseUrl })
  const adminApi = yield* HttpApiClient.makeWith(AdminApi, { httpClient: client, baseUrl })

  return {
    login: {
      Email: api["Login.Email"],
      Linear: api["Login.Linear"],
      Authenticator: api["Login.Authenticator"],
    },
    admin: {
      Email: adminApi["Login.Email"],
      Authenticator: adminApi["Login.Authenticator"],
      Careless: adminApi["Login.Careless"],
    },
    account: api.account,
    client,
    cookies,
  }
})

type Browser = Effect.Success<ReturnType<typeof openBrowser>>

export const lastCode = Effect.gen(function* () {
  const { codes } = yield* World

  const sent = yield* Ref.get(codes)

  return yield* Effect.fromOption(Array.last(sent))
})

export const confirmEmail = Effect.fnUntraced(function* (login: Browser["login"], email: EmailAddress) {
  yield* login.Email.start({ payload: { email } })
  const code = yield* lastCode
  yield* login.Email.confirm({ payload: { code } })
})

export const linearState = (url: string) => String.replace(url, /^.*state=/, "")

export const failsWith = Effect.fnUntraced(function* <A, E, R>(effect: Effect.Effect<A, E, R>, error: E) {
  const actual = yield* Effect.flip(effect)
  assert.deepStrictEqual(actual, error)
})

export const withApp = Effect.fnUntraced(function* <E>(
  test: Effect.Effect<void, E, HttpClient.HttpClient | World | Scope.Scope>,
) {
  const app = yield* Layer.build(AppLayer)
  yield* test.pipe(Effect.provideContext(app))
})

export const appTest = <E>(name: string, test: Parameters<typeof withApp<E>>[0]) =>
  it.effect(name, () => withApp(test))
