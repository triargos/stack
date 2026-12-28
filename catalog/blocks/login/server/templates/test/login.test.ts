import { NodeHttpServer } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { UnauthenticatedHttpError } from "@repo/contract/identity"
import { LoginApi } from "@repo/contract/login"
import {
  EmailDomainNotAllowedHttpError,
  LoginAttemptExpiredHttpError,
  LoginAttemptLimitExceededHttpError,
  LoginCodeInvalidHttpError,
  LoginRateLimitExceededHttpError,
} from "@repo/contract/login-http-errors"
import { RecentLoginRequiredHttpError } from "@repo/contract/recent-login"
import { SessionApi } from "@repo/contract/session"
import { TwoFactorApi } from "@repo/contract/two-factor"
import {
  TwoFactorCodeInvalidHttpError,
  TwoFactorCodeRequiredHttpError,
  TwoFactorTryLimitExceededHttpError,
} from "@repo/contract/two-factor-http-errors"
import { EmailAddress } from "@repo/domain/email-address"
import { LoginCode } from "@repo/domain/login-attempt"
import { AuthenticatorCode, type TwoFactorCode, TwoFactorSecret } from "@repo/domain/two-factor"
import { AuthenticatorCodes, AuthenticatorCodesLayer } from "@repo/modules/authenticator-codes"
import {
  Array,
  Clock,
  ConfigProvider,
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
import { type Cookies, FetchHttpClient, HttpClient, HttpEffect, HttpRouter } from "effect/http"
import { HttpApi, HttpApiBuilder, HttpApiClient } from "effect/http-api"
import { TestClock, TestConsole } from "effect/testing"
import { Identity } from "../src/identity.ts"
import { LoginControllerLayer } from "../src/login/login-controller.ts"
import { SessionControllerLayer } from "../src/session/session-controller.ts"
import { TwoFactorControllerLayer } from "../src/two-factor/two-factor-controller.ts"

// The groups of this block alone: the app's Api also holds those of other blocks.
const LoginBlockApi = HttpApi.make("api").add(LoginApi, SessionApi, TwoFactorApi).prefix("/api")

const Routes = HttpApiBuilder.layer(LoginBlockApi).pipe(
  Layer.provide([LoginControllerLayer, SessionControllerLayer, TwoFactorControllerLayer]),
  Layer.provide(Identity),
)

const baseUrl = "https://app.test"

const settings = {
  BASE_URL: baseUrl,
  LOGIN_EMAIL_DOMAINS: "example.com",
  REGISTRATION: "open",
  SESSION_SECRET: "only-for-tests-0123456789abcdefghij",
  ENCRYPTION_KEYS: "b25seS1mb3ItdGVzdHMtMDEyMzQ1Njc4OWFiY2RlZmc=",
  EMAIL_SENDER: "console",
}

/** The app answers each request in this process, whatever its host: over HTTPS, as the cookies are for that alone. */
const fetchFromApp = (changes: Partial<typeof settings>) =>
  Layer.effect(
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
      ConfigProvider.layerAdd(ConfigProvider.fromUnknown({ ...settings, ...changes }), { asPrimary: true }),
    ]),
  )

const testLayer = (changes: Partial<typeof settings> = {}) =>
  Layer.mergeAll(
    fetchFromApp(changes),
    FetchHttpClient.layer,
    AuthenticatorCodesLayer,
    SecureRandom.layerWebCrypto,
  )

/** A client of the API with cookies of its own. */
const openBrowser = Effect.gen(function* () {
  const cookies = yield* Ref.make<ReadonlyArray<Cookies.Cookie>>([])
  const httpClient = yield* Effect.map(HttpClient.HttpClient, HttpClient.withCookiesRef(cookies))

  return yield* HttpApiClient.makeWith(LoginBlockApi, { httpClient, baseUrl })
})

type Browser = Effect.Success<typeof openBrowser>

/** An address no other test has. */
const freshEmail = SecureRandom.SecureRandom.use((secureRandom) => secureRandom.uuidV4()).pipe(
  Effect.flatMap((uuid) => Schema.decodeEffect(EmailAddress)(`${uuid}@example.com`)),
)

/** The last email to `email`. */
const readLastEmail = Effect.fn("readLastEmail")(function* (email: EmailAddress) {
  // @effect-diagnostics-next-line unstableApiUsage:off -- the emails are printed: this reads what was.
  const lines = yield* TestConsole.logLines

  const lastEmail = Array.findLast(
    Array.filter(lines, Predicate.isString),
    String.startsWith(`Email to ${email}: `),
  )

  return yield* Effect.fromOption(lastEmail)
})

/** The code in the last email to `email`. */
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
  yield* browser.login.startLogin({ payload: { email } })
  const code = yield* readLoginCode(email)
  const payload = twoFactorCode === undefined ? { code } : { code, twoFactorCode }
  yield* browser.login.confirmLogin({ payload })
})

const otherCode = (code: LoginCode) => LoginCode.make(code === "00000000" ? "11111111" : "00000000")

/** Turns two-factor authentication on for the browser's user, and returns their authenticator app. */
const enableTwoFactor = Effect.fn("enableTwoFactor")(function* (browser: Browser) {
  const authenticatorCodes = yield* AuthenticatorCodes
  const { uri } = yield* browser.twoFactor.startTwoFactorSetup()
  const secret = TwoFactorSecret.make(new URL(uri).searchParams.get("secret") ?? "")

  const readAuthenticatorCode = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis

    return yield* authenticatorCodes.authenticatorCodeAt(secret, Math.floor(now / 30_000))
  })

  const code = yield* readAuthenticatorCode
  const { recoveryCodes } = yield* browser.twoFactor.enableTwoFactor({ payload: { code } })

  return { readAuthenticatorCode, recoveryCodes }
})

layer(testLayer())("Login", (it) => {
  it.effect("logs a browser in with the emailed code, and out again", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const email = yield* freshEmail
      const before = yield* Effect.flip(browser.session.getCurrentUser())
      assert.deepStrictEqual(before, UnauthenticatedHttpError.make({}))

      yield* logIn(browser, email)
      const user = yield* browser.session.getCurrentUser()
      assert.strictEqual(user.email, email)

      yield* browser.session.logOut()
      const after = yield* Effect.flip(browser.session.getCurrentUser())
      assert.deepStrictEqual(after, UnauthenticatedHttpError.make({}))
    }),
  )

  it.effect("accepts a code only in the browser that asked for it, once, and for 15 minutes", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const stranger = yield* openBrowser
      const email = yield* freshEmail
      const expired = LoginAttemptExpiredHttpError.make({})

      yield* browser.login.startLogin({ payload: { email } })
      const code = yield* readLoginCode(email)
      const inOtherBrowser = yield* Effect.flip(stranger.login.confirmLogin({ payload: { code } }))
      assert.deepStrictEqual(inOtherBrowser, expired)

      yield* browser.login.confirmLogin({ payload: { code } })
      const secondTime = yield* Effect.flip(browser.login.confirmLogin({ payload: { code } }))
      assert.deepStrictEqual(secondTime, expired)

      yield* browser.login.startLogin({ payload: { email } })
      const lateCode = yield* readLoginCode(email)
      yield* TestClock.adjust("15 minutes")
      const late = yield* Effect.flip(browser.login.confirmLogin({ payload: { code: lateCode } }))
      assert.deepStrictEqual(late, expired)
    }),
  )

  it.effect("ends an attempt after five wrong codes, however many arrive at once", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const email = yield* freshEmail
      yield* browser.login.startLogin({ payload: { email } })
      const code = yield* readLoginCode(email)
      const guess = browser.login.confirmLogin({ payload: { code: otherCode(code) } }).pipe(Effect.flip)
      const refusals = yield* Effect.replicateEffect(guess, 12, { concurrency: 12 })
      assert.lengthOf(Array.filter(refusals, Schema.is(LoginCodeInvalidHttpError)), 5)

      const refusal = yield* Effect.flip(browser.login.confirmLogin({ payload: { code } }))
      assert.deepStrictEqual(refusal, LoginAttemptExpiredHttpError.make({}))
    }),
  )

  it.effect("sends an address no more than five open codes, however many are asked for at once", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const email = yield* freshEmail
      const start = browser.login.startLogin({ payload: { email } })
      const refusals = yield* start.pipe(Effect.exit, Effect.replicateEffect(8, { concurrency: 8 }))
      assert.lengthOf(Array.filter(refusals, Exit.isSuccess), 5)
      const refusal = yield* Effect.flip(start)
      assert.deepStrictEqual(refusal, LoginAttemptLimitExceededHttpError.make({}))

      yield* TestClock.adjust("15 minutes")
      yield* start
    }),
  )

  it.effect("asks for a recent login ten minutes later, and logging in again gives one", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const email = yield* freshEmail
      yield* logIn(browser, email)
      yield* browser.twoFactor.startTwoFactorSetup()

      yield* TestClock.adjust("10 minutes")
      yield* browser.session.getCurrentUser()
      const refusal = yield* Effect.flip(browser.twoFactor.startTwoFactorSetup())
      assert.deepStrictEqual(refusal, RecentLoginRequiredHttpError.make({ email }))

      yield* logIn(browser, email)
      yield* browser.twoFactor.startTwoFactorSetup()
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

      // Turning it on ends the sessions that were opened without it.
      yield* browser.session.getCurrentUser()
      const ended = yield* Effect.flip(otherBrowser.session.getCurrentUser())
      assert.deepStrictEqual(ended, UnauthenticatedHttpError.make({}))

      // The code that finished the setup is used up.
      const usedCode = yield* readAuthenticatorCode
      yield* otherBrowser.login.startLogin({ payload: { email } })
      const code = yield* readLoginCode(email)

      const confirm = (twoFactorCode: TwoFactorCode) =>
        otherBrowser.login.confirmLogin({ payload: { code, twoFactorCode } })

      const withoutCode = yield* Effect.flip(otherBrowser.login.confirmLogin({ payload: { code } }))
      assert.deepStrictEqual(withoutCode, TwoFactorCodeRequiredHttpError.make({}))
      const withUsedCode = yield* Effect.flip(confirm(usedCode))
      assert.deepStrictEqual(withUsedCode, TwoFactorCodeInvalidHttpError.make({}))

      yield* TestClock.adjust("30 seconds")
      yield* Effect.flatMap(readAuthenticatorCode, confirm)
      yield* otherBrowser.session.getCurrentUser()

      const [recoveryCode] = recoveryCodes
      assert.isDefined(recoveryCode)
      yield* logIn(otherBrowser, email, recoveryCode)
      const usedTwice = yield* Effect.flip(logIn(otherBrowser, email, recoveryCode))
      assert.deepStrictEqual(usedTwice, TwoFactorCodeInvalidHttpError.make({}))

      yield* browser.twoFactor.disableTwoFactor()
      yield* logIn(otherBrowser, email)
    }),
  )

  it.effect("lets no one guess second codes, not even over several login attempts", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const guesser = yield* openBrowser
      const email = yield* freshEmail
      yield* logIn(browser, email)
      const { readAuthenticatorCode } = yield* enableTwoFactor(browser)
      yield* TestClock.adjust("30 seconds")
      const rightCode = yield* readAuthenticatorCode
      const wrongCode = AuthenticatorCode.make(rightCode === "000000" ? "111111" : "000000")

      const guessThrice = Effect.gen(function* () {
        yield* guesser.login.startLogin({ payload: { email } })
        const code = yield* readLoginCode(email)
        const guess = guesser.login.confirmLogin({ payload: { code, twoFactorCode: wrongCode } })

        return yield* guess.pipe(Effect.flip, Effect.replicateEffect(3))
      })

      const refusals = yield* Effect.replicateEffect(guessThrice, 2).pipe(Effect.map(Array.flatten))
      assert.lengthOf(Array.filter(refusals, Schema.is(TwoFactorCodeInvalidHttpError)), 5)
      const refusal = yield* Effect.flip(logIn(guesser, email, rightCode))
      assert.deepStrictEqual(refusal, TwoFactorTryLimitExceededHttpError.make({}))

      yield* TestClock.adjust("15 minutes")
      yield* Effect.flatMap(readAuthenticatorCode, (code) => logIn(guesser, email, code))
    }),
  )
})

layer(testLayer({ REGISTRATION: "closed" }))("Login with closed registration", (it) => {
  it.effect("answers an address without an account as any other, and tells it only by email", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const email = yield* freshEmail
      yield* browser.login.startLogin({ payload: { email } })
      const message = yield* readLastEmail(email)
      assert.include(message, "You have no account")
    }),
  )
})

layer(testLayer())("Login limits", (it) => {
  it.effect("refuses an address of another domain, a subdomain included", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser

      const refusals = yield* Effect.forEach(
        ["ada@evil.example", "ada@sub.example.com", "ada@evilexample.com"],
        (address) =>
          Schema.decodeEffect(EmailAddress)(address).pipe(
            Effect.flatMap((email) => Effect.flip(browser.login.startLogin({ payload: { email } }))),
          ),
        { concurrency: 1 },
      )

      const refusal = EmailDomainNotAllowedHttpError.make({})
      assert.deepStrictEqual(refusals, [refusal, refusal, refusal])
    }),
  )

  it.effect("emails no more than thirty codes in 15 minutes for one network, whatever the addresses", () =>
    Effect.gen(function* () {
      const browser = yield* openBrowser
      const start = Effect.flatMap(freshEmail, (email) => browser.login.startLogin({ payload: { email } }))
      yield* TestClock.adjust("15 minutes")
      yield* Effect.replicateEffect(start, 30)
      const refusal = yield* Effect.flip(start)
      assert.deepStrictEqual(refusal, LoginRateLimitExceededHttpError.make({}))
      yield* TestClock.adjust("15 minutes")
      yield* start
    }),
  )
})
