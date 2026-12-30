import { assert, describe, it } from "@effect/vitest"
import { Array, Context, DateTime, Effect, Exit, Layer, Ref, Schema, String } from "effect"
import { type HttpClient, HttpClientRequest } from "effect/http"
import { TestClock } from "effect/testing"
import { TwoFactorRequiredError } from "../examples/policies.ts"
import { LinearLogin } from "../examples/linear-login.ts"
import * as AuthPolicy from "../src/auth-policy.ts"
import { LoginExpiredError, NotLoggedInError, RateLimitExceededError } from "../src/login-error.ts"
import { CodeInvalidError } from "../examples/code-invalid-error.ts"
import { Authenticated, CurrentLogin, EmailAddress, findAuthentication, Login } from "../src/login.ts"
import {
  anna,
  appTest,
  authenticatorCode,
  bob,
  confirmEmail,
  failsWith,
  lastCode,
  linearState,
  openBrowser,
  wrongAuthenticatorCode,
} from "./app.ts"

const isRateLimitExceeded = Schema.is(RateLimitExceededError)

class Domains extends Context.Service<Domains, string>()("@repo/auth-kit/test/security.test/Domains") {}

const DomainsPolicy = AuthPolicy.make("Domains", { error: [] })

const DomainsPolicyLayer = AuthPolicy.layer(DomainsPolicy, () =>
  Effect.map(Domains, (domains) => {
    assert.strictEqual(domains, "given to the layer")
  }),
).pipe(Layer.provide(Layer.succeed(Domains, "given to the layer")))

const annasLogin = Login.make({
  email: anna,
  authentications: [
    Authenticated.make({ method: "Email", email: anna, details: {}, at: DateTime.makeUnsafe(0) }),
  ],
})

const isRefused = (text: string) => Exit.isFailure(Schema.decodeExit(EmailAddress)(text))

const startLinearFrom = (client: HttpClient.HttpClient) => (address: string) =>
  HttpClientRequest.post("https://app.test/login/linear").pipe(
    HttpClientRequest.setHeader("x-test-address", address),
    HttpClientRequest.bodyJsonUnsafe({}),
    client.execute,
    Effect.map(({ status }) => status),
  )

describe("a login is safe:", () => {
  appTest(
    "logging in again ends this browser's earlier session",
    Effect.gen(function* () {
      const { login, account, cookies } = yield* openBrowser()
      yield* confirmEmail(login, bob)
      const stolen = yield* Ref.get(cookies)
      yield* confirmEmail(login, bob)
      yield* Ref.set(cookies, stolen)
      yield* failsWith(account.me(), NotLoggedInError.make({}))
    }),
  )

  appTest(
    "a second factor has 15 minutes after the first confirm",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* login.Email.start({ payload: { email: anna } })
      yield* TestClock.adjust("14 minutes")
      const code = yield* lastCode
      yield* failsWith(login.Email.confirm({ payload: { code } }), TwoFactorRequiredError.make({}))
      yield* TestClock.adjust("2 minutes")
      yield* login.Authenticator.confirm({ payload: { code: authenticatorCode } })
    }),
  )

  appTest(
    "a login ends 15 minutes after its first confirm, whatever starts after it",
    Effect.gen(function* () {
      const { login, cookies } = yield* openBrowser()
      yield* failsWith(confirmEmail(login, anna), TwoFactorRequiredError.make({}))
      const kept = yield* Ref.get(cookies)
      yield* TestClock.adjust("14 minutes")
      yield* login.Linear.start({ payload: {} })
      yield* Ref.set(cookies, kept)
      yield* TestClock.adjust("2 minutes")
      yield* failsWith(
        login.Authenticator.confirm({ payload: { code: authenticatorCode } }),
        LoginExpiredError.make({}),
      )
    }),
  )

  appTest(
    "a refused second factor does not give more time",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* failsWith(confirmEmail(login, anna), TwoFactorRequiredError.make({}))
      yield* TestClock.adjust("14 minutes")
      yield* failsWith(
        login.Authenticator.confirm({ payload: { code: wrongAuthenticatorCode } }),
        CodeInvalidError.make({}),
      )
      yield* TestClock.adjust("2 minutes")
      yield* failsWith(
        login.Authenticator.confirm({ payload: { code: authenticatorCode } }),
        LoginExpiredError.make({}),
      )
    }),
  )

  appTest(
    "a login of one flow is unknown to another",
    Effect.gen(function* () {
      const { login, admin, account } = yield* openBrowser()
      const { url } = yield* login.Linear.start({ payload: {} })
      yield* failsWith(
        login.Linear.confirm({ payload: { state: linearState(url), code: "anna" } }),
        TwoFactorRequiredError.make({}),
      )

      yield* failsWith(
        admin.Authenticator.confirm({ payload: { code: authenticatorCode } }),
        LoginExpiredError.make({}),
      )
      yield* failsWith(account.me(), NotLoggedInError.make({}))
    }),
  )

  appTest(
    "a challenge is answered only through the method that started it, and only once",
    Effect.gen(function* () {
      const { admin, login } = yield* openBrowser()
      yield* admin.Email.start({ payload: { email: anna } })
      yield* failsWith(admin.Careless.confirm({ payload: {} }), LoginExpiredError.make({}))

      yield* login.Email.start({ payload: { email: anna } })
      const code = yield* lastCode
      yield* failsWith(login.Email.confirm({ payload: { code } }), TwoFactorRequiredError.make({}))
      yield* failsWith(login.Email.confirm({ payload: { code } }), LoginExpiredError.make({}))
    }),
  )

  appTest(
    "an IPv6 network is one network, whichever of its addresses is used",
    Effect.gen(function* () {
      const { client } = yield* openBrowser()
      const startFrom = startLinearFrom(client)
      yield* Effect.forEach(Array.range(1, 300), (i) => startFrom(`2001:db8:1:1::${i}`), { concurrency: 1 })
      const same = yield* startFrom("2001:db8:1:1::ffff")
      const other = yield* startFrom("2001:db8:1:2::1")
      assert.deepStrictEqual([same, other], [429, 200])
    }),
  )

  appTest(
    "IPv4 addresses are not one network on a server that listens on IPv6",
    Effect.gen(function* () {
      const { client } = yield* openBrowser()
      const startFrom = startLinearFrom(client)
      yield* Effect.repeat(startFrom("::ffff:192.0.2.1"), { times: 299 })
      const same = yield* startFrom("192.0.2.1")
      const other = yield* startFrom("::ffff:192.0.2.2")
      assert.deepStrictEqual([same, other], [429, 200])
    }),
  )

  appTest(
    "one network starts 300 logins in 15 minutes",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* Effect.forEach(
        Array.range(1, 300),
        (i) => login.Email.start({ payload: { email: EmailAddress.make(`p${i}@example.com`) } }),
        { concurrency: 1 },
      )

      const refused = yield* Effect.flip(login.Email.start({ payload: { email: bob } }))
      assert(isRateLimitExceeded(refused))
      assert.include(refused.message, "Please try again in 15 minutes.")
      yield* TestClock.adjust("15 minutes")
      yield* login.Email.start({ payload: { email: bob } })
    }),
  )

  it("a long wrong address is refused at once", () => {
    assert.isTrue(isRefused(`a@${String.repeat(".", 200_000)}@`))
  })

  it("an address is one address", () => {
    const longName = String.repeat("a", 5000)

    const texts = [
      "1,anna@example.com",
      "2;anna@example.com",
      "x<anna@example.com",
      `${longName}@example.com`,
    ]

    assert.isTrue(Array.every(texts, isRefused))
  })

  it.effect("a policy uses the service its own layer was given", () =>
    Effect.gen(function* () {
      const policy = yield* Layer.build(DomainsPolicyLayer)

      yield* DomainsPolicy.use(({ check }) => check).pipe(
        Effect.provide(policy),
        Effect.provideService(CurrentLogin, annasLogin),
        Effect.provideService(Domains, "around the request"),
      )
    }),
  )

  it.effect("a login tells what a method found out, and when", () =>
    Effect.gen(function* () {
      const at = yield* DateTime.now
      const details = { workspaceId: "our-workspace" }

      const login = Login.make({
        email: anna,
        authentications: [Authenticated.make({ method: "Linear", email: anna, details, at })],
      })

      const linear = yield* Effect.fromOption(findAuthentication(login, LinearLogin))
      assert.deepStrictEqual(linear, { ...details, at })
    }),
  )
})
