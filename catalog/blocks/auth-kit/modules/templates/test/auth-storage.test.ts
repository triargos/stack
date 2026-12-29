import { NodeHttpServer } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import * as AuthFlow from "@repo/auth-kit/AuthFlow"
import * as AuthMethod from "@repo/auth-kit/AuthMethod"
import * as AuthSessions from "@repo/auth-kit/AuthSessions"
import { CurrentLogin, EmailAddress } from "@repo/auth-kit/login"
import { NotLoggedInError } from "@repo/auth-kit/login-error"
import { Array, ConfigProvider, Context, Effect, Exit, Layer, Option, Ref, Result, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import {
  type Cookies,
  FetchHttpClient,
  HttpClient,
  HttpEffect,
  HttpRouter,
  HttpServerRequest,
} from "effect/http"
import { HttpApi, HttpApiBuilder, HttpApiClient, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { type User, Users } from "../src/auth/application/users.ts"
import { AuthStorageLayer } from "../src/auth/infrastructure/auth-storage.ts"
import { DrizzleUsersLayer } from "../src/auth/infrastructure/drizzle-users.ts"

const Code = Schema.Literals(["right", "wrong"])

class CodeInvalidError extends Schema.TaggedError<CodeInvalidError, { readonly brand: unique symbol }>()(
  "CodeInvalidError",
  {},
  { httpApiStatus: 422 },
) {}

const TestLogin = AuthMethod.make("Test", {
  start: { payload: Schema.Struct({ email: EmailAddress }) },
  confirm: { payload: Schema.Struct({ code: Code }), error: [CodeInvalidError] },
})

const TestLoginLayer = AuthMethod.layer(TestLogin, {
  challenge: Schema.Struct({ email: EmailAddress }),
  start: ({ email }) => Effect.succeed({ challenge: { email } }),
  confirm: ({ code }, { email }) =>
    code === "right" ? Effect.succeed({ email }) : Effect.fail(CodeInvalidError.make({})),
})

class CurrentUser extends Context.Service<CurrentUser, User>()(
  "@repo/modules/test/auth-storage.test/CurrentUser",
) {}

/** @effect-expect-leaking HttpServerRequest */
class AppSessions extends AuthSessions.Service<AppSessions>()("AppSessions", { user: CurrentUser }) {}

const AppSessionsLayer = AuthSessions.layer(AppSessions, {
  findUser: (userId) => Users.use((users) => users.findById(userId)),
})

class AppLogin extends AuthFlow.Service<AppLogin>()("AppLogin", { methods: [TestLogin], policies: [] }) {}

const AppLoginLayer = AuthFlow.layer(AppLogin, {
  onSuccess: Effect.fnUntraced(function* (login) {
    const users = yield* Users
    const sessions = yield* AppSessions
    const user = yield* users.findOrCreate(login.email)
    yield* sessions.create({ userId: user.id, login })
  }),
})

const Me = Schema.Struct({ email: Schema.String, methods: Schema.Array(Schema.String) })

class AccountApi extends HttpApiGroup.make("account")
  .add(
    HttpApiEndpoint.get("me", "/me", { success: Me }),
    HttpApiEndpoint.post("logOut", "/log-out"),
    HttpApiEndpoint.post("logOutOthers", "/log-out-others"),
  )
  .middleware(AppSessions.RequireLogin) {}

const Api = HttpApi.make("api").add(AccountApi).addHttpApi(AppLogin.httpApi)

const AccountHandlersLayer = HttpApiBuilder.group(
  Api,
  "account",
  Effect.fnUntraced(function* (handlers) {
    const sessions = yield* AppSessions

    return handlers.handleAll({
      me: Effect.fnUntraced(function* () {
        const { email } = yield* CurrentUser
        const { confirmations } = yield* CurrentLogin

        return { email, methods: Array.map(confirmations, ({ method }) => method) }
      }),
      logOut: () => sessions.end,
      logOutOthers: () => sessions.endOthers,
    })
  }),
)

const Routes = HttpApiBuilder.layer(Api).pipe(
  Layer.provide([AuthFlow.layerHttpApi(AppLogin, Api), AccountHandlersLayer]),
  Layer.provide([AppLoginLayer, TestLoginLayer]),
  Layer.provide(AppSessionsLayer),
  Layer.provide([AuthStorageLayer, DrizzleUsersLayer]),
)

const baseUrl = "https://app.test"

const settings = { BASE_URL: baseUrl, SESSION_SECRET: "only-for-tests-0123456789abcdefghij" }

const AppFetchLayer = Layer.effect(
  FetchHttpClient.Fetch,
  Effect.gen(function* () {
    const app = yield* HttpRouter.toHttpEffect(Routes)
    const context = yield* Effect.context()
    const secureRandom = yield* SecureRandom.SecureRandom
    const network = yield* secureRandom.uuidV4()

    // The limit per network outlives a run, so each has a network of its own.
    const fromNetwork = Effect.updateService(app, HttpServerRequest.HttpServerRequest, (request) =>
      request.modify({ remoteAddress: Option.some(network) }),
    )

    const answer = HttpEffect.toWebHandlerWith<never, Effect.Services<typeof app>>(context)(fromNetwork)

    return (input, init) => answer(new Request(input, init))
  }),
).pipe(
  Layer.provide([
    NodeHttpServer.layerHttpServices,
    SecureRandom.layerWebCrypto,
    ConfigProvider.layerAdd(ConfigProvider.fromUnknown(settings), { asPrimary: true }),
  ]),
)

const openBrowser = Effect.gen(function* () {
  const cookies = yield* Ref.make<ReadonlyArray<Cookies.Cookie>>([])
  const httpClient = yield* Effect.map(HttpClient.HttpClient, HttpClient.withCookiesRef(cookies))
  const api = yield* HttpApiClient.makeWith(Api, { httpClient, baseUrl })

  return { cookies, account: api.account, login: api["Login.Test"] }
})

type Browser = Effect.Success<typeof openBrowser>

const freshEmail = Effect.gen(function* () {
  const secureRandom = yield* SecureRandom.SecureRandom
  const uuid = yield* secureRandom.uuidV4()

  return EmailAddress.make(`${uuid}@example.com`)
})

const logIn = Effect.fn("logIn")(function* ({ login }: Browser, email: EmailAddress) {
  yield* login.start({ payload: { email } })
  yield* login.confirm({ payload: { code: "right" } })
})

const isLoggedOut = Effect.fn("isLoggedOut")(function* ({ account }: Browser) {
  const error = yield* Effect.flip(account.me())
  assert.deepStrictEqual(error, NotLoggedInError.make({}))
})

const TestLayer = Layer.mergeAll(AppFetchLayer, FetchHttpClient.layer, SecureRandom.layerWebCrypto)

layer(TestLayer, { excludeTestServices: true })("AuthKit on Postgres and Better Auth", (it) => {
  it.effect("a session holds the login until it is ended, and logging in again ends the previous one", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const email = yield* freshEmail
      yield* isLoggedOut(browser)

      yield* logIn(browser, email)
      const me = yield* browser.account.me()
      assert.deepStrictEqual(me, { email, methods: ["Test"] })

      const stolen = yield* Ref.get(browser.cookies)
      assert.deepStrictEqual(
        Array.map(stolen, ({ name }) => name),
        ["__Host-session"],
      )

      yield* logIn(browser, email)
      yield* browser.account.me()

      const thief = yield* openBrowser
      yield* Ref.set(thief.cookies, stolen)
      yield* isLoggedOut(thief)

      yield* browser.account.logOut()
      yield* isLoggedOut(browser)
    }),
  )

  it.effect("every other session of the same person can be ended", () =>
    Effect.gen(function* () {
      const laptop = yield* openBrowser
      const phone = yield* openBrowser
      const stranger = yield* openBrowser
      const email = yield* freshEmail
      const other = yield* freshEmail

      yield* logIn(laptop, email)
      yield* logIn(phone, email)
      yield* logIn(stranger, other)
      yield* laptop.account.logOutOthers()

      yield* isLoggedOut(phone)
      yield* laptop.account.me()
      yield* stranger.account.me()
    }),
  )

  it.effect("20 parallel confirms log in once, and 5 of 20 parallel guesses are looked at", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const email = yield* freshEmail

      const confirmAtOnce = (code: typeof Code.Type) =>
        Effect.forEach(Array.range(1, 20), () => Effect.exit(browser.login.confirm({ payload: { code } })), {
          concurrency: 20,
        })

      yield* browser.login.start({ payload: { email } })
      const confirms = yield* confirmAtOnce("right")
      assert.strictEqual(Array.countBy(confirms, Exit.isSuccess), 1)

      yield* browser.login.start({ payload: { email } })
      const guesses = yield* confirmAtOnce("wrong")
      const isWrongCode = Schema.is(CodeInvalidError)

      const looked = Array.filter(guesses, (exit) =>
        exit.pipe(Exit.findError, Result.match({ onSuccess: isWrongCode, onFailure: () => false })),
      )

      assert.strictEqual(looked.length, 5)
    }),
  )
})
