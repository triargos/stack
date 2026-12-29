import { assert, describe, it } from "@effect/vitest"
import { Array, Context, Effect, Exit, Layer, Ref, Schema, String } from "effect"
import { TestClock } from "effect/testing"
import { TwoFactorRequiredError } from "../examples/policies.ts"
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
  World,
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
    "a method that forgot to lower-case the email does not skip two-factor",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      const { url } = yield* login.Linear.start()
      const exit = yield* Effect.exit(login.Linear.confirm({ state: linearState(url), code: "anna-capital" }))
      assert.isTrue(Exit.isFailure(exit))
    }),
  )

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
      yield* login.Email.start({ email: anna })
      yield* TestClock.adjust("14 minutes")
      const code = yield* lastCode
      yield* failsWith(login.Email.confirm({ code }), TwoFactorRequiredError.make({}))
      yield* TestClock.adjust("2 minutes")
      yield* login.Authenticator.confirm({ code: authenticatorCode })
    }),
  )

  appTest(
    "a second factor that sends a code never logs in alone",
    Effect.gen(function* () {
      const { admin, account } = yield* openBrowser()
      yield* failsWith(admin.Sms.start(), LoginExpiredError.make({}))

      yield* admin.Email.start({ email: bob })
      const code = yield* lastCode
      yield* failsWith(admin.Email.confirm({ code }), SmsRequiredError.make({}))
      yield* admin.Sms.start()
      const textedCode = yield* lastCode
      yield* failsWith(admin.Sms.confirm({ code: wrongCode }), CodeInvalidError.make({}))
      yield* failsWith(account.me(), NotLoggedInError.make({}))

      yield* admin.Sms.confirm({ code: textedCode })
      const { confirmedBy } = yield* account.me()
      assert.deepStrictEqual(confirmedBy, ["Email", "Sms"])
    }),
  )

  appTest(
    "a flow does not count a method it does not list",
    Effect.gen(function* () {
      const { login, admin, account } = yield* openBrowser()
      const { url } = yield* login.Linear.start()
      yield* failsWith(
        login.Linear.confirm({ state: linearState(url), code: "anna" }),
        TwoFactorRequiredError.make({}),
      )
      yield* admin.Sms.start()
      const code = yield* lastCode
      yield* failsWith(admin.Sms.confirm({ code }), LoginExpiredError.make({}))
      yield* failsWith(account.me(), NotLoggedInError.make({}))
    }),
  )

  appTest(
    "an answer that fails gives no session",
    Effect.gen(function* () {
      const { login, account } = yield* openBrowser()
      const { broken } = yield* World
      yield* login.Email.start({ email: bob })
      const code = yield* lastCode
      yield* Ref.set(broken, "store-after-session")
      const exit = yield* Effect.exit(login.Email.confirm({ code }))
      yield* Ref.set(broken, "nothing")
      const me = yield* Effect.exit(account.me())
      assert.strictEqual(Exit.isSuccess(exit), Exit.isSuccess(me))
    }),
  )

  appTest(
    "one network starts 30 logins in 15 minutes",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* Effect.forEach(
        Array.range(1, 30),
        (i) => login.Email.start({ email: EmailAddress.make(`p${i}@example.com`) }),
        { concurrency: 1 },
      )
      const refused = yield* Effect.flip(login.Email.start({ email: bob }))
      assert(isTooManyTries(refused))
      yield* TestClock.adjust("15 minutes")
      yield* login.Email.start({ email: bob })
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
})
