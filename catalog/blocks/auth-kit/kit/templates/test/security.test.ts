import { assert, describe, it } from "@effect/vitest"
import { Array, Context, DateTime, Effect, Exit, Layer, Ref, Schema, String } from "effect"
import { TestClock } from "effect/testing"
import { TwoFactorRequiredError } from "../examples/policies.ts"
import { LinearLogin } from "../examples/linear-login.ts"
import * as AuthPolicy from "../src/auth-policy.ts"
import { SmsRequiredError } from "../examples/sms-login.ts"
import { LoginExpiredError, NotLoggedInError, TooManyTriesError } from "../src/login-error.ts"
import { CodeInvalidError } from "../examples/code-invalid-error.ts"
import { CurrentLogin, EmailAddress, Login } from "../src/login.ts"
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
  wrongCode,
} from "./app.ts"

const isTooManyTries = Schema.is(TooManyTriesError)

class Domains extends Context.Service<Domains, string>()("@repo/auth-kit/test/security.test/Domains") {}

const DomainsPolicy = AuthPolicy.make("Domains", { error: [] })

const DomainsPolicyLayer = AuthPolicy.layer(DomainsPolicy, () =>
  Effect.map(Domains, (domains) => {
    assert.strictEqual(domains, "given to the layer")
  }),
).pipe(Layer.provide(Layer.succeed(Domains, "given to the layer")))

const isRefused = (text: string) => Exit.isFailure(Schema.decodeExit(EmailAddress)(text))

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
    "a login ends 15 minutes after its first confirm",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* login.Email.start({ payload: { email: anna } })
      const code = yield* lastCode
      yield* failsWith(login.Email.confirm({ payload: { code } }), TwoFactorRequiredError.make({}))
      yield* TestClock.adjust("14 minutes")
      const { url } = yield* login.Linear.start({ payload: {} })
      yield* failsWith(
        login.Linear.confirm({ payload: { state: linearState(url), code: "anna" } }),
        TwoFactorRequiredError.make({}),
      )

      yield* TestClock.adjust("2 minutes")
      yield* failsWith(
        login.Authenticator.confirm({ payload: { code: authenticatorCode } }),
        LoginExpiredError.make({}),
      )
    }),
  )

  appTest(
    "a second factor that sends a code never logs in alone",
    Effect.gen(function* () {
      const { admin, account } = yield* openBrowser()
      yield* failsWith(admin.Sms.start({ payload: {} }), LoginExpiredError.make({}))

      yield* admin.Email.start({ payload: { email: bob } })
      const code = yield* lastCode
      yield* failsWith(admin.Email.confirm({ payload: { code } }), SmsRequiredError.make({}))
      yield* admin.Sms.start({ payload: {} })
      const textedCode = yield* lastCode
      yield* failsWith(admin.Sms.confirm({ payload: { code: wrongCode } }), CodeInvalidError.make({}))
      yield* failsWith(account.me(), NotLoggedInError.make({}))

      yield* admin.Sms.confirm({ payload: { code: textedCode } })
      const { confirmedBy } = yield* account.me()
      assert.deepStrictEqual(confirmedBy, ["Email", "Sms"])
    }),
  )

  appTest(
    "a flow does not count a method it does not list",
    Effect.gen(function* () {
      const { login, admin, account } = yield* openBrowser()
      const { url } = yield* login.Linear.start({ payload: {} })
      yield* failsWith(
        login.Linear.confirm({ payload: { state: linearState(url), code: "anna" } }),
        TwoFactorRequiredError.make({}),
      )

      yield* admin.Sms.start({ payload: {} })
      const code = yield* lastCode
      yield* failsWith(admin.Sms.confirm({ payload: { code } }), LoginExpiredError.make({}))
      yield* failsWith(account.me(), NotLoggedInError.make({}))
    }),
  )

  appTest(
    "one network starts 30 logins in 15 minutes",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* Effect.forEach(
        Array.range(1, 30),
        (i) => login.Email.start({ payload: { email: EmailAddress.make(`p${i}@example.com`) } }),
        { concurrency: 1 },
      )

      const refused = yield* Effect.flip(login.Email.start({ payload: { email: bob } }))
      assert(isTooManyTries(refused))
      yield* TestClock.adjust("15 minutes")
      yield* login.Email.start({ payload: { email: bob } })
    }),
  )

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
        Effect.provideService(CurrentLogin, Login.make({ email: anna, confirmations: [] })),
        Effect.provideService(Domains, "around the request"),
      )
    }),
  )

  it.effect("a login tells what a method found out, and when", () =>
    Effect.gen(function* () {
      const at = yield* DateTime.now
      const details = { workspaceId: "our-workspace" }
      const login = Login.make({ email: anna, confirmations: [{ method: "Linear", at, details }] })
      const linear = yield* Effect.fromOption(login.get(LinearLogin))
      assert.deepStrictEqual(linear, { ...details, at })
    }),
  )
})
