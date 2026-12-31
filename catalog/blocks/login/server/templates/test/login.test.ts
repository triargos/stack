import { NodeHttpServer } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { EmailAddress } from "@repo/auth-kit/login"
import { LoginExpiredError, NotLoggedInError, RateLimitExceededError } from "@repo/auth-kit/login-error"
import { AuthenticatorApi } from "@repo/contract/authenticator-api"
import { LoginCode, LoginCodeInvalidHttpError } from "@repo/contract/email-login"
import {
  DomainNotAllowedHttpError,
  LoggedInAsOtherPersonHttpError,
  LoginNotRecentHttpError,
  RegistrationClosedHttpError,
} from "@repo/contract/login-policies"
import { LoginService } from "@repo/contract/login-service"
import { SessionApi } from "@repo/contract/session"
import { TwoFactorCodeInvalidHttpError, TwoFactorRequiredHttpError } from "@repo/contract/two-factor-login"
import { AuthenticatorSecret, type TwoFactorCode } from "@repo/domain/two-factor"
import { AppEnvironment } from "@repo/modules/app-environment"
import { AuthenticatorCodes, AuthenticatorCodesLayer } from "@repo/modules/authenticator-codes"
import {
  Array,
  Clock,
  ConfigProvider,
  DateTime,
  Effect,
  Exit,
  Layer,
  Option,
  Predicate,
  Ref,
  Schema,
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
  HttpServerRequest,
} from "effect/http"
import { HttpApi, HttpApiBuilder, HttpApiClient } from "effect/http-api"
import { TestClock, TestConsole } from "effect/testing"
import { IdentityLayer } from "../src/identity.ts"
import { LoginControllerLayer } from "../src/login/login-controller.ts"
import { SessionControllerLayer } from "../src/session/session-controller.ts"
import { AuthenticatorControllerLayer } from "../src/two-factor/authenticator-controller.ts"

const LoginBlockApi = HttpApi.make("api")
  .add(SessionApi, AuthenticatorApi, ...LoginService.groups)
  .prefix("/api")

const Routes = HttpApiBuilder.layer(LoginBlockApi).pipe(
  Layer.provide([LoginControllerLayer, SessionControllerLayer, AuthenticatorControllerLayer]),
  Layer.provide(IdentityLayer),
  Layer.provide(Layer.succeed(AppEnvironment, "development")),
)

const isRateLimitExceeded = Schema.is(RateLimitExceededError)

const baseUrl = "https://app.test"

const settings = {
  BASE_URL: baseUrl,
  LOGIN_EMAIL_DOMAINS: "example.com",
  REGISTRATION: "open",
  SESSION_SECRET: "only-for-tests-0123456789abcdefghij",
  ENCRYPTION_KEY: "b25seS1mb3ItdGVzdHMtMDEyMzQ1Njc4OWFiY2RlZmc=",
}

const fetchFromApp = (changes: Partial<typeof settings>) =>
  Layer.effect(
    FetchHttpClient.Fetch,
    Effect.gen(function* () {
      const app = yield* HttpRouter.toHttpEffect(Routes)
      const context = yield* Effect.context()

      // The limit per network outlives a run, so each browser has a network of its own.
      const fromNetwork = Effect.updateService(app, HttpServerRequest.HttpServerRequest, (request) =>
        request.modify({ remoteAddress: Option.fromUndefinedOr(request.headers["x-test-network"]) }),
      )

      const answer = HttpEffect.toWebHandlerWith<never, Effect.Services<typeof app>>(context)(fromNetwork)

      return (input, init) => answer(new Request(input, init))
    }),
  ).pipe(
    Layer.provide([
      NodeHttpServer.layerHttpServices,
      ConfigProvider.layerAdd(ConfigProvider.fromUnknown({ ...settings, ...changes }), { asPrimary: true }),
    ]),
  )

/** The test clock starts in 1970, when every login would be old enough to be deleted. */
const StartNowLayer = TestClock.withLive(DateTime.now).pipe(
  Effect.map(DateTime.toEpochMillis),
  Effect.flatMap(TestClock.setTime),
  Layer.effectDiscard,
)

const testLayer = (changes: Partial<typeof settings> = {}) =>
  Layer.mergeAll(
    fetchFromApp(changes).pipe(Layer.provide(StartNowLayer)),
    FetchHttpClient.layer,
    AuthenticatorCodesLayer,
    SecureRandom.layerWebCrypto,
  )

const openBrowser = Effect.gen(function* () {
  const cookies = yield* Ref.make<ReadonlyArray<Cookies.Cookie>>([])
  const secureRandom = yield* SecureRandom.SecureRandom
  const subnets = yield* Effect.replicateEffect(secureRandom.intBetween(0, 65_535), 3)

  const network = `2001:${Array.join(
    Array.map(subnets, (subnet) => subnet.toString(16)),
    ":",
  )}::1`

  const httpClient = yield* Effect.map(HttpClient.HttpClient, (client) =>
    client.pipe(
      HttpClient.withCookiesRef(cookies),
      HttpClient.mapRequest(HttpClientRequest.setHeader("x-test-network", network)),
    ),
  )

  const api = yield* HttpApiClient.makeWith(LoginBlockApi, { httpClient, baseUrl })

  return {
    session: api.session,
    authenticator: api.authenticator,
    email: api["Login.Email"],
    twoFactor: api["Login.TwoFactor"],
  }
})

type Browser = Effect.Success<typeof openBrowser>

const freshEmail = SecureRandom.SecureRandom.use((secureRandom) => secureRandom.uuidV4()).pipe(
  Effect.flatMap((uuid) => Schema.decodeEffect(EmailAddress)(`${uuid}@example.com`)),
)

const readLastEmail = Effect.fn("readLastEmail")(function* (email: EmailAddress) {
  // @effect-diagnostics-next-line unstableApiUsage:off -- the emails are printed: this reads what was.
  const lines = yield* TestConsole.logLines

  const lastEmail = Array.findLast(
    Array.filter(lines, Predicate.isString),
    String.startsWith(`Email to ${email}: `),
  )

  return yield* Effect.fromOption(lastEmail)
})

const readLoginCode = Effect.fn("readLoginCode")(function* (email: EmailAddress) {
  const lastEmail = yield* readLastEmail(email)

  return yield* String.match(/\d{8}(?= is your login code)/)(lastEmail).pipe(
    Option.map(([code]) => LoginCode.make(code)),
    Effect.fromOption,
  )
})

const logIn = Effect.fn("logIn")(function* (
  browser: Browser,
  email: EmailAddress,
  twoFactorCode?: TwoFactorCode,
) {
  yield* browser.email.start({ payload: { email } })
  const code = yield* readLoginCode(email)
  const confirm = browser.email.confirm({ payload: { code } })

  yield* twoFactorCode === undefined
    ? confirm
    : confirm.pipe(
        Effect.catchTag("TwoFactorRequiredHttpError", () =>
          browser.twoFactor.confirm({ payload: { code: twoFactorCode } }),
        ),
      )
})

const otherCode = (code: LoginCode) => LoginCode.make(code === "00000000" ? "11111111" : "00000000")

const enableTwoFactor = Effect.fn("enableTwoFactor")(function* (browser: Browser) {
  const authenticatorCodes = yield* AuthenticatorCodes
  const { uri } = yield* browser.authenticator.setUpAuthenticator()
  const secret = AuthenticatorSecret.make(new URL(uri).searchParams.get("secret") ?? "")

  const readAuthenticatorCode = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis

    return yield* authenticatorCodes.authenticatorCodeAt(secret, Math.floor(now / 30_000))
  })

  const code = yield* readAuthenticatorCode
  const { recoveryCodes } = yield* browser.authenticator.enableAuthenticator({ payload: { code } })

  return { readAuthenticatorCode, recoveryCodes }
})

layer(testLayer())("Login", (it) => {
  it.effect("logs a browser in with the emailed code, and out again", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const email = yield* freshEmail
      const before = yield* Effect.flip(browser.session.getCurrentUser())
      assert.deepStrictEqual(before, NotLoggedInError.make({}))

      yield* logIn(browser, email)
      const user = yield* browser.session.getCurrentUser()
      assert.strictEqual(user.email, email)

      yield* browser.session.logOut()
      const after = yield* Effect.flip(browser.session.getCurrentUser())
      assert.deepStrictEqual(after, NotLoggedInError.make({}))
    }),
  )

  it.effect("accepts a code only in the browser that asked for it, once, and for 15 minutes", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const stranger = yield* openBrowser
      const email = yield* freshEmail
      const expired = LoginExpiredError.make({})

      yield* browser.email.start({ payload: { email } })
      const code = yield* readLoginCode(email)
      const inOtherBrowser = yield* Effect.flip(stranger.email.confirm({ payload: { code } }))
      assert.deepStrictEqual(inOtherBrowser, expired)

      yield* browser.email.confirm({ payload: { code } })
      const secondTime = yield* Effect.flip(browser.email.confirm({ payload: { code } }))
      assert.deepStrictEqual(secondTime, expired)

      yield* browser.email.start({ payload: { email } })
      const lateCode = yield* readLoginCode(email)
      yield* TestClock.adjust("15 minutes")
      const late = yield* Effect.flip(browser.email.confirm({ payload: { code: lateCode } }))
      assert.deepStrictEqual(late, expired)
    }),
  )

  it.effect("sends an address no more than five open codes, however many are asked for at once", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const email = yield* freshEmail
      const start = browser.email.start({ payload: { email } })
      const refusals = yield* start.pipe(Effect.exit, Effect.replicateEffect(8, { concurrency: 8 }))
      assert.lengthOf(Array.filter(refusals, Exit.isSuccess), 5)
      const refusal = yield* Effect.flip(start)
      assert.isTrue(isRateLimitExceeded(refusal))
    }),
  )

  it.effect("asks for a recent login ten minutes later, and logging in again gives one", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const email = yield* freshEmail
      yield* logIn(browser, email)
      yield* browser.authenticator.setUpAuthenticator()

      yield* TestClock.adjust("10 minutes")
      yield* browser.session.getCurrentUser()
      const refusal = yield* Effect.flip(browser.authenticator.setUpAuthenticator())
      assert.deepStrictEqual(refusal, LoginNotRecentHttpError.make({}))

      yield* logIn(browser, email)
      yield* browser.authenticator.setUpAuthenticator()
    }),
  )

  it.effect("logs in someone else only after a log-out", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const [email, otherEmail] = yield* Effect.all([freshEmail, freshEmail], { concurrency: 1 })
      yield* logIn(browser, email)

      const refusal = yield* Effect.flip(logIn(browser, otherEmail))
      assert.deepStrictEqual(refusal, LoggedInAsOtherPersonHttpError.make({}))
      const user = yield* browser.session.getCurrentUser()
      assert.strictEqual(user.email, email)

      yield* browser.session.logOut()
      yield* logIn(browser, otherEmail)
      const nextUser = yield* browser.session.getCurrentUser()
      assert.strictEqual(nextUser.email, otherEmail)
    }),
  )

  it.effect("asks who turned two-factor authentication on for a second code, each good for one login", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const otherBrowser = yield* openBrowser
      const email = yield* freshEmail
      yield* logIn(otherBrowser, email)
      yield* logIn(browser, email)
      const { readAuthenticatorCode, recoveryCodes } = yield* enableTwoFactor(browser)

      yield* browser.session.getCurrentUser()
      const ended = yield* Effect.flip(otherBrowser.session.getCurrentUser())
      assert.deepStrictEqual(ended, NotLoggedInError.make({}))

      // The code that finished the setup is used up.
      const usedCode = yield* readAuthenticatorCode
      yield* otherBrowser.email.start({ payload: { email } })
      const code = yield* readLoginCode(email)

      const withoutCode = yield* Effect.flip(otherBrowser.email.confirm({ payload: { code } }))
      assert.deepStrictEqual(withoutCode, TwoFactorRequiredHttpError.make({}))
      const notYet = yield* Effect.flip(otherBrowser.session.getCurrentUser())
      assert.deepStrictEqual(notYet, NotLoggedInError.make({}))

      const confirm = (secondCode: TwoFactorCode) =>
        otherBrowser.twoFactor.confirm({ payload: { code: secondCode } })

      const withUsedCode = yield* Effect.flip(confirm(usedCode))
      assert.deepStrictEqual(withUsedCode, TwoFactorCodeInvalidHttpError.make({}))

      const [recoveryCode] = recoveryCodes
      assert.isDefined(recoveryCode)
      yield* confirm(recoveryCode)
      yield* otherBrowser.session.getCurrentUser()

      const usedTwice = yield* Effect.flip(logIn(otherBrowser, email, recoveryCode))
      assert.deepStrictEqual(usedTwice, TwoFactorCodeInvalidHttpError.make({}))
      yield* TestClock.adjust("30 seconds")
      yield* Effect.flatMap(readAuthenticatorCode, confirm)

      yield* browser.authenticator.disableAuthenticator()
      const turnedOff = yield* readLastEmail(email)
      assert.include(turnedOff, "was turned off")
      yield* logIn(otherBrowser, email)
      yield* browser.authenticator.disableAuthenticator()
      const afterSecondTurnOff = yield* readLastEmail(email)
      assert.include(afterSecondTurnOff, "is your login code")
    }),
  )
})

layer(testLayer({ REGISTRATION: "closed" }))("Login with closed registration", (it) => {
  it.effect("tells only who has the emailed code that the address has no account", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const email = yield* freshEmail
      yield* browser.email.start({ payload: { email } })
      const code = yield* readLoginCode(email)
      const guess = yield* Effect.flip(browser.email.confirm({ payload: { code: otherCode(code) } }))
      assert.deepStrictEqual(guess, LoginCodeInvalidHttpError.make({}))
      const refusal = yield* Effect.flip(browser.email.confirm({ payload: { code } }))
      assert.deepStrictEqual(refusal, RegistrationClosedHttpError.make({}))
    }),
  )
})

layer(testLayer())("Login after a change of the encryption key", (it) => {
  it.effect("a recovery code still works, and two-factor authentication can be set up again", () =>
    Effect.gen(function* () {
      const email = yield* freshEmail
      const browser = yield* openBrowser
      yield* logIn(browser, email)
      const { recoveryCodes } = yield* enableTwoFactor(browser)
      const [recoveryCode] = recoveryCodes
      assert.isDefined(recoveryCode)

      const otherKey = "YW5vdGhlci1rZXktMDEyMzQ1Njc4OWFiY2RlZmdoaWo="
      const restarted = yield* testLayer({ ENCRYPTION_KEY: otherKey }).pipe(Layer.fresh, Layer.build)

      yield* Effect.gen(function* () {
        const later = yield* openBrowser
        yield* logIn(later, email, recoveryCode)
        yield* later.authenticator.disableAuthenticator()
        yield* enableTwoFactor(later)
      }).pipe(Effect.provide(restarted))
    }),
  )
})

layer(testLayer())("Login limits", (it) => {
  it.effect("one network cannot use up the emails that an address may get", () =>
    Effect.gen(function* () {
      const stranger = yield* openBrowser
      const browser = yield* openBrowser
      const email = yield* freshEmail
      const start = stranger.email.start({ payload: { email } })
      yield* start.pipe(Effect.exit, Effect.repeat({ times: 24 }))
      const refusal = yield* Effect.flip(start)
      assert.isTrue(isRateLimitExceeded(refusal))
      yield* logIn(browser, email)

      const others = yield* Effect.replicateEffect(openBrowser, 14)
      yield* Effect.forEach(others, (other) => other.email.start({ payload: { email } }), { concurrency: 1 })
      const last = yield* openBrowser
      const tooMany = yield* Effect.flip(last.email.start({ payload: { email } }))
      assert.isTrue(isRateLimitExceeded(tooMany))
    }),
  )

  it.effect("refuses an address of another domain, a subdomain included", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser

      const refusals = yield* Effect.forEach(
        ["ada@evil.example", "ada@sub.example.com", "ada@evilexample.com"],
        (address) =>
          Schema.decodeEffect(EmailAddress)(address).pipe(
            Effect.flatMap((email) => Effect.flip(browser.email.start({ payload: { email } }))),
          ),
        { concurrency: 1 },
      )

      const refusal = DomainNotAllowedHttpError.make({})
      assert.deepStrictEqual(refusals, [refusal, refusal, refusal])
    }),
  )
})
