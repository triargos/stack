import { assert, describe, it } from "@effect/vitest"
import {
  Array,
  Effect,
  Exit,
  Formatter,
  Logger,
  MutableList,
  MutableRef,
  Record,
  Ref,
  Schema,
  Tracer,
} from "effect"
import { Cookies, HttpClientError, HttpClientRequest } from "effect/http"
import { TestClock } from "effect/testing"
import { CodeInvalidError } from "../examples/code-invalid-error.ts"
import { WorkspaceNotAllowedError } from "../examples/linear-login.ts"
import { DomainNotAllowedError, TwoFactorRequiredError } from "../examples/policies.ts"
import type { EmailAddress } from "../src/login.ts"
import {
  LoginExpiredError,
  NotLoggedInError,
  OAuthLoginFailedError,
  RateLimitExceededError,
} from "../src/login-error.ts"
import {
  anna,
  appTest,
  authenticatorCode,
  bob,
  confirmEmail,
  eve,
  failsWith,
  lastCode,
  stateIn,
  openBrowser,
  withApp,
  World,
  wrongAuthenticatorCode,
  wrongCode,
} from "./app.ts"

class RecordedSpan extends Tracer.NativeSpan {
  private readonly see: (value: Record.ReadonlyRecord<string, unknown>) => void

  constructor(
    options: ConstructorParameters<typeof Tracer.NativeSpan>[0],
    see: (value: Record.ReadonlyRecord<string, unknown>) => void,
  ) {
    super(options)
    this.see = see
  }

  override end(endTime: bigint, exit: Exit.Exit<unknown, unknown>) {
    super.end(endTime, exit)
    // Exporters send the cause of a failed span, and never the value of a successful one.
    const cause = Exit.getCause(exit)
    this.see({ name: this.name, attributes: Array.fromIterable(this.attributes), events: this.events, cause })
  }
}

const isRateLimitExceeded = Schema.is(RateLimitExceededError)

const isLoginExpired = Schema.is(LoginExpiredError)

describe("a login", () => {
  appTest(
    "goes from the first step to a session, and works once",
    Effect.gen(function* () {
      const { login, account } = yield* openBrowser()

      const { url } = yield* login.Linear.start({ payload: {} })
      const confirmation = { state: stateIn(url), code: "anna" }

      yield* failsWith(
        login.Linear.confirm({ payload: { ...confirmation, state: "forged" } }),
        OAuthLoginFailedError.make({}),
      )

      yield* failsWith(login.Linear.confirm({ payload: confirmation }), TwoFactorRequiredError.make({}))

      const { stored } = yield* World
      const saved = yield* Effect.map(Ref.get(stored), Array.join("\n"))
      assert.include(saved, "our-workspace")
      assert.notInclude(saved, "only-linear-knows")

      yield* failsWith(
        login.Authenticator.confirm({ payload: { code: wrongAuthenticatorCode } }),
        CodeInvalidError.make({}),
      )

      yield* login.Authenticator.confirm({ payload: { code: authenticatorCode } })

      const { user, authenticatedWith } = yield* account.me()
      assert.strictEqual(user.email, anna)
      assert.deepStrictEqual(authenticatedWith, ["Linear", "Authenticator"])

      yield* failsWith(login.Linear.confirm({ payload: confirmation }), LoginExpiredError.make({}))
      yield* failsWith(
        login.Authenticator.confirm({ payload: { code: authenticatorCode } }),
        LoginExpiredError.make({}),
      )
    }),
  )

  appTest(
    "is over after 5 tries, and a new one gives new tries",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* login.Email.start({ payload: { email: bob } })

      yield* Effect.repeat(
        failsWith(login.Email.confirm({ payload: { code: wrongCode } }), CodeInvalidError.make({})),
        {
          times: 4,
        },
      )

      yield* failsWith(
        login.Email.confirm({ payload: { code: yield* lastCode } }),
        LoginExpiredError.make({}),
      )

      yield* confirmEmail(login, bob)
    }),
  )

  appTest(
    "stores nothing for a try, nor for one after the 5",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* login.Email.start({ payload: { email: bob } })
      const { stored } = yield* World
      const before = yield* Ref.get(stored)

      const confirm = login.Email.confirm({ payload: { code: wrongCode } })

      yield* failsWith(confirm, CodeInvalidError.make({})).pipe(Effect.repeat({ times: 4 }))
      yield* failsWith(confirm, LoginExpiredError.make({})).pipe(Effect.repeat({ times: 9 }))

      const after = yield* Ref.get(stored)
      assert.deepStrictEqual(after, before)
    }),
  )
})

appTest(
  "a method that declares no details saves nothing else that it found",
  Effect.gen(function* () {
    const { admin } = yield* openBrowser()
    yield* admin.Careless.start({ payload: { email: bob } })
    yield* admin.Careless.confirm({ payload: {} })

    const { stored } = yield* World
    const saved = yield* Effect.map(Ref.get(stored), Array.join("\n"))
    assert.include(saved, "Authenticated")
    assert.notInclude(saved, "only-linear-knows")
  }),
)

describe("no answer within a login", () => {
  appTest(
    "is a 401, which would load the login page again",
    Effect.gen(function* () {
      const { client } = yield* openBrowser()

      const post = (path: string, body: Record.ReadonlyRecord<string, string>) =>
        HttpClientRequest.post(`https://app.test/login/${path}`).pipe(
          HttpClientRequest.bodyJsonUnsafe(body),
          client.execute,
          Effect.map(({ status }) => status),
        )

      const expired = yield* post("email/confirm", { code: wrongCode })
      yield* post("email", { email: anna })
      const invalid = yield* post("email/confirm", { code: wrongCode })
      const twoFactor = yield* post("email/confirm", { code: yield* lastCode })
      assert.deepStrictEqual([expired, invalid, twoFactor], [410, 422, 403])
    }),
  )
})

describe("policies", () => {
  appTest(
    "refuse an email domain, and a Linear workspace, that is not allowed",
    Effect.gen(function* () {
      const { login, account } = yield* openBrowser()

      yield* failsWith(confirmEmail(login, eve), DomainNotAllowedError.make({}))

      const { url } = yield* login.Linear.start({ payload: {} })

      yield* failsWith(
        login.Linear.confirm({ payload: { state: stateIn(url), code: "anna-elsewhere" } }),
        WorkspaceNotAllowedError.make({}),
      )

      yield* failsWith(account.me(), NotLoggedInError.make({}))
    }),
  )
})

describe("a pending login", () => {
  appTest(
    "expires after 15 minutes",
    Effect.gen(function* () {
      const { login, cookies } = yield* openBrowser()
      yield* login.Email.start({ payload: { email: bob } })
      const sent = yield* Ref.get(cookies)
      yield* TestClock.adjust("16 minutes")

      yield* failsWith(
        login.Email.confirm({ payload: { code: yield* lastCode } }),
        LoginExpiredError.make({}),
      )

      // A thief does not honour the cookie's own expiry.
      yield* Ref.set(
        cookies,
        Array.map(sent, ({ name, value }) => Cookies.makeCookieUnsafe(name, value, { domain: "app.test" })),
      )

      yield* failsWith(
        login.Email.confirm({ payload: { code: yield* lastCode } }),
        LoginExpiredError.make({}),
      )
    }),
  )

  appTest(
    "starts from nothing when another first step starts",
    Effect.gen(function* () {
      const { login, account } = yield* openBrowser()
      yield* failsWith(confirmEmail(login, anna), TwoFactorRequiredError.make({}))
      const { url } = yield* login.Linear.start({ payload: {} })

      yield* failsWith(
        login.Authenticator.confirm({ payload: { code: authenticatorCode } }),
        LoginExpiredError.make({}),
      )

      yield* failsWith(
        login.Linear.confirm({ payload: { state: stateIn(url), code: "anna" } }),
        TwoFactorRequiredError.make({}),
      )

      yield* login.Authenticator.confirm({ payload: { code: authenticatorCode } })

      const { authenticatedWith } = yield* account.me()
      assert.deepStrictEqual(authenticatedWith, ["Linear", "Authenticator"])
    }),
  )

  appTest(
    "drops the authentications of another person",
    Effect.gen(function* () {
      const { login, account } = yield* openBrowser()
      const { url } = yield* login.Linear.start({ payload: {} })

      yield* failsWith(
        login.Linear.confirm({ payload: { state: stateIn(url), code: "anna" } }),
        TwoFactorRequiredError.make({}),
      )

      yield* confirmEmail(login, bob)

      const { user, authenticatedWith } = yield* account.me()
      assert.strictEqual(user.email, bob)
      assert.deepStrictEqual(authenticatedWith, ["Email"])
    }),
  )

  appTest(
    "refuses a second step without a first, and a code of another method",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* failsWith(
        login.Authenticator.confirm({ payload: { code: authenticatorCode } }),
        LoginExpiredError.make({}),
      )

      yield* login.Email.start({ payload: { email: anna } })
      yield* failsWith(
        login.Authenticator.confirm({ payload: { code: authenticatorCode } }),
        LoginExpiredError.make({}),
      )

      yield* failsWith(
        login.Linear.confirm({ payload: { state: "", code: "anna" } }),
        LoginExpiredError.make({}),
      )
    }),
  )

  appTest(
    "is gone after the login, also for a browser that kept the cookie",
    Effect.gen(function* () {
      const { login, cookies } = yield* openBrowser()
      yield* login.Email.start({ payload: { email: bob } })
      const kept = yield* Ref.get(cookies)
      const code = yield* lastCode
      yield* login.Email.confirm({ payload: { code } })

      yield* Ref.set(cookies, kept)
      yield* failsWith(login.Email.confirm({ payload: { code } }), LoginExpiredError.make({}))
    }),
  )

  appTest(
    "belongs to the browser that started it",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      const other = yield* openBrowser()
      yield* login.Email.start({ payload: { email: bob } })

      yield* failsWith(
        other.login.Email.confirm({ payload: { code: yield* lastCode } }),
        LoginExpiredError.make({}),
      )
    }),
  )
})

const startEmail = (email: EmailAddress) =>
  openBrowser().pipe(Effect.flatMap(({ login }) => login.Email.start({ payload: { email } })))

describe("tries", () => {
  appTest(
    "of the second step do not use those of the first",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* failsWith(confirmEmail(login, anna), TwoFactorRequiredError.make({}))

      yield* Effect.repeat(
        failsWith(
          login.Authenticator.confirm({ payload: { code: wrongAuthenticatorCode } }),
          CodeInvalidError.make({}),
        ),
        { times: 3 },
      )

      yield* login.Authenticator.confirm({ payload: { code: authenticatorCode } })
    }),
  )

  appTest(
    "stop more than 5 emails to one address from one network",
    Effect.gen(function* () {
      yield* Effect.repeat(startEmail(anna), { times: 4 })
      const refused = yield* Effect.flip(startEmail(anna))
      assert.isTrue(isRateLimitExceeded(refused))
      yield* startEmail(bob)
      yield* TestClock.adjust("1 hour")
      yield* startEmail(anna)
    }),
  )

  appTest(
    "of a second step belong to the person: a new login gives no new ones",
    Effect.gen(function* () {
      const guessFiveTimes = Effect.gen(function* () {
        const { login } = yield* openBrowser()
        const { url } = yield* login.Linear.start({ payload: {} })
        yield* failsWith(
          login.Linear.confirm({ payload: { state: stateIn(url), code: "anna" } }),
          TwoFactorRequiredError.make({}),
        )
        yield* Effect.repeat(
          failsWith(
            login.Authenticator.confirm({ payload: { code: wrongAuthenticatorCode } }),
            CodeInvalidError.make({}),
          ),
          { times: 4 },
        )
      })

      yield* Effect.repeat(guessFiveTimes, { times: 3 })

      const other = yield* openBrowser()
      yield* failsWith(confirmEmail(other.login, anna), TwoFactorRequiredError.make({}))

      const error = yield* Effect.flip(
        other.login.Authenticator.confirm({ payload: { code: authenticatorCode } }),
      )

      assert(isRateLimitExceeded(error))
    }),
  )

  appTest(
    "let 5 of 20 parallel guesses reach the handler",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      const { url } = yield* login.Linear.start({ payload: {} })

      const errors = yield* Effect.forEach(
        Array.range(1, 20),
        () => Effect.flip(login.Linear.confirm({ payload: { state: stateIn(url), code: "guess" } })),
        { concurrency: 20 },
      )

      assert.lengthOf(Array.filter(errors, isLoginExpired), 15)

      const { providerCalls } = yield* World
      assert.strictEqual(MutableRef.get(providerCalls), 5)
    }),
  )
})

describe("secrets", () => {
  appTest(
    "stay in a cookie that only the server reads, new for every start",
    Effect.gen(function* () {
      const { client } = yield* openBrowser()

      const start = HttpClientRequest.post("https://app.test/login/linear").pipe(
        HttpClientRequest.bodyJsonUnsafe({}),
        client.execute,
        Effect.map(({ cookies }) => cookies.pipe(Cookies.toSetCookieHeaders, Array.join("\n"))),
      )

      const pattern = /^__Host-login=[0-9a-f-]{36}; Path=\/; HttpOnly; Secure; SameSite=Lax$/

      const first = yield* start
      const second = yield* start
      assert.match(first, pattern)
      assert.match(second, pattern)
      assert.notStrictEqual(first, second)
    }),
  )

  it.effect("are not in a log or a span, and the store does not have the cookie", () => {
    const seen = MutableList.make<string>()

    const see = (value: Record.ReadonlyRecord<string, unknown>) =>
      MutableList.append(seen, Formatter.format(value))

    const recordingTracer = Tracer.make({
      span: (options) => new RecordedSpan(options, see),
    })

    return Effect.gen(function* () {
      const { login, cookies } = yield* openBrowser()
      yield* login.Email.start({ payload: { email: anna } })
      const [cookie] = yield* Ref.get(cookies)
      const code = yield* lastCode
      yield* failsWith(login.Email.confirm({ payload: { code: wrongCode } }), CodeInvalidError.make({}))
      yield* failsWith(login.Email.confirm({ payload: { code } }), TwoFactorRequiredError.make({}))
      yield* failsWith(
        login.Authenticator.confirm({ payload: { code: wrongAuthenticatorCode } }),
        CodeInvalidError.make({}),
      )

      const { stored } = yield* World
      const entries = yield* Ref.get(stored)
      assert.notInclude(Array.join(entries, "\n"), cookie?.value ?? "")
      const everything = Array.join(MutableList.takeAll(seen), "\n")

      assert.include(everything, "Email.confirm")
      assert.notInclude(everything, anna)
      assert.notInclude(everything, code)
      assert.notInclude(everything, wrongCode)
      assert.notInclude(everything, `"${wrongAuthenticatorCode}"`)
      assert.notInclude(everything, cookie?.value ?? "")
    }).pipe(
      withApp,
      Effect.withTracer(recordingTracer),
      Effect.withLogger(Logger.make(({ message, cause }) => see({ message, cause }))),
    )
  })
})

describe("parallel confirms", () => {
  appTest(
    "of one code create one session",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* login.Email.start({ payload: { email: bob } })
      const code = yield* lastCode

      const exits = yield* Effect.forEach(
        Array.range(1, 5),
        () => Effect.exit(login.Email.confirm({ payload: { code } })),
        { concurrency: 5 },
      )

      const { sessions } = yield* World
      const created = yield* Ref.get(sessions)
      assert.lengthOf(Array.filter(exits, Exit.isSuccess), 1)
      assert.strictEqual(created, 1)
    }),
  )

  appTest(
    "of one second factor create one session",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* failsWith(confirmEmail(login, anna), TwoFactorRequiredError.make({}))

      yield* Effect.forEach(
        Array.range(1, 5),
        () => Effect.exit(login.Authenticator.confirm({ payload: { code: authenticatorCode } })),
        { concurrency: 5 },
      )

      const { sessions } = yield* World
      const created = yield* Ref.get(sessions)
      assert.strictEqual(created, 1)
    }),
  )
})

describe("a broken login store", () => {
  appTest(
    "gives no session",
    Effect.gen(function* () {
      const { isStoreBroken, sessions } = yield* World
      const { login } = yield* openBrowser()
      yield* login.Email.start({ payload: { email: bob } })
      const code = yield* lastCode
      yield* Ref.set(isStoreBroken, true)
      const error = yield* Effect.flip(login.Email.confirm({ payload: { code } }))
      assert.isTrue(HttpClientError.isHttpClientError(error))

      const created = yield* Ref.get(sessions)
      assert.strictEqual(created, 0)
    }),
  )
})
