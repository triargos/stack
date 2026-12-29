import { assert, describe, it } from "@effect/vitest"
import {
  Array,
  Duration,
  Effect,
  Exit,
  Formatter,
  Logger,
  MutableList,
  Record,
  Ref,
  Schema,
  Tracer,
} from "effect"
import { Cookies, FetchHttpClient, HttpClientRequest } from "effect/http"
import { TestClock } from "effect/testing"
import { CodeInvalidError } from "../examples/code-invalid-error.ts"
import { WorkspaceNotAllowedError } from "../examples/linear-login.ts"
import { DomainNotAllowedError, TwoFactorRequiredError } from "../examples/policies.ts"
import type { EmailAddress } from "../src/login.ts"
import {
  LoginExpiredError,
  LoginUnavailableError,
  NotLoggedInError,
  TooManyTriesError,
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
  linearState,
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

const isTooManyTries = Schema.is(TooManyTriesError)

const isLoginUnavailable = Schema.is(LoginUnavailableError)

describe.each(["HttpApi", "RPC"] as const)("a login over %s", (transport) => {
  appTest(
    "goes from the first step to a session, and works once",
    Effect.gen(function* () {
      const { login, account } = yield* openBrowser(transport)

      const { url } = yield* login.Linear.start()
      const confirmation = { state: linearState(url), code: "anna" }

      yield* failsWith(login.Linear.confirm({ ...confirmation, state: "forged" }), CodeInvalidError.make({}))
      yield* failsWith(login.Linear.confirm(confirmation), TwoFactorRequiredError.make({}))
      yield* failsWith(
        login.Authenticator.confirm({ code: wrongAuthenticatorCode }),
        CodeInvalidError.make({}),
      )
      yield* login.Authenticator.confirm({ code: authenticatorCode })

      const { user, confirmedBy } = yield* account.me()
      assert.strictEqual(user.email, anna)
      assert.deepStrictEqual(confirmedBy, ["Linear", "Authenticator"])

      yield* failsWith(login.Linear.confirm(confirmation), LoginExpiredError.make({}))
      yield* failsWith(login.Authenticator.confirm({ code: authenticatorCode }), LoginExpiredError.make({}))
    }),
  )

  appTest(
    "tells how long to wait after too many tries",
    Effect.gen(function* () {
      const { login } = yield* openBrowser(transport)
      yield* login.Email.start({ email: bob })

      yield* Effect.repeat(failsWith(login.Email.confirm({ code: wrongCode }), CodeInvalidError.make({})), {
        times: 4,
      })

      yield* TestClock.adjust("5 minutes")
      const error = yield* Effect.flip(login.Email.confirm({ code: yield* lastCode }))
      assert(isTooManyTries(error))
      assert.strictEqual(Duration.toMinutes(error.retryAfter), 10)
    }),
  )

  appTest(
    "fails with LoginUnavailableError when the server cannot be reached",
    Effect.gen(function* () {
      const { login } = yield* openBrowser(transport)
      const error = yield* Effect.flip(login.Email.start({ email: bob }))
      assert(isLoginUnavailable(error))
    }).pipe(Effect.provideService(FetchHttpClient.Fetch, () => Promise.reject(new Error("offline")))),
  )
})

describe("no answer within a login", () => {
  appTest(
    "is a 401, which would open the login dialog again",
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

      const { url } = yield* login.Linear.start()

      yield* failsWith(
        login.Linear.confirm({ state: linearState(url), code: "anna-elsewhere" }),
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
      yield* login.Email.start({ email: bob })
      const sent = yield* Ref.get(cookies)
      yield* TestClock.adjust("16 minutes")

      yield* failsWith(login.Email.confirm({ code: yield* lastCode }), LoginExpiredError.make({}))

      // A thief does not honour the cookie's own expiry.
      yield* Ref.set(
        cookies,
        Array.map(sent, ({ name, value }) => Cookies.makeCookieUnsafe(name, value, { domain: "app.test" })),
      )
      yield* failsWith(login.Email.confirm({ code: yield* lastCode }), LoginExpiredError.make({}))
    }),
  )

  appTest(
    "cannot be kept alive by starting again: a confirmation counts for 15 minutes",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* failsWith(confirmEmail(login, anna), TwoFactorRequiredError.make({}))
      yield* TestClock.adjust("10 minutes")
      yield* login.Linear.start()
      yield* TestClock.adjust("10 minutes")

      yield* failsWith(login.Authenticator.confirm({ code: authenticatorCode }), LoginExpiredError.make({}))
    }),
  )

  appTest(
    "keeps a confirmation when another method starts",
    Effect.gen(function* () {
      const { login, account } = yield* openBrowser()
      yield* failsWith(confirmEmail(login, anna), TwoFactorRequiredError.make({}))
      const { url } = yield* login.Linear.start()

      yield* failsWith(
        login.Linear.confirm({ state: linearState(url), code: "anna" }),
        TwoFactorRequiredError.make({}),
      )
      yield* login.Authenticator.confirm({ code: authenticatorCode })

      const { confirmedBy } = yield* account.me()
      assert.deepStrictEqual(confirmedBy, ["Email", "Linear", "Authenticator"])
    }),
  )

  appTest(
    "drops the confirmations of another person",
    Effect.gen(function* () {
      const { login, account } = yield* openBrowser()
      const { url } = yield* login.Linear.start()

      yield* failsWith(
        login.Linear.confirm({ state: linearState(url), code: "anna" }),
        TwoFactorRequiredError.make({}),
      )
      yield* confirmEmail(login, bob)

      const { user, confirmedBy } = yield* account.me()
      assert.strictEqual(user.email, bob)
      assert.deepStrictEqual(confirmedBy, ["Email"])
    }),
  )

  appTest(
    "refuses a second step without a first, and a code of another method",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* failsWith(login.Authenticator.confirm({ code: authenticatorCode }), LoginExpiredError.make({}))

      yield* login.Email.start({ email: anna })
      yield* failsWith(login.Authenticator.confirm({ code: authenticatorCode }), LoginExpiredError.make({}))
      yield* failsWith(login.Linear.confirm({ state: "", code: "anna" }), LoginExpiredError.make({}))
    }),
  )

  appTest(
    "is gone after the login, also for a browser that kept the cookie",
    Effect.gen(function* () {
      const { login, cookies } = yield* openBrowser()
      yield* login.Email.start({ email: bob })
      const kept = yield* Ref.get(cookies)
      const code = yield* lastCode
      yield* login.Email.confirm({ code })

      yield* Ref.set(cookies, kept)
      yield* failsWith(login.Email.confirm({ code }), LoginExpiredError.make({}))
    }),
  )

  appTest(
    "belongs to the browser that started it",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      const other = yield* openBrowser()
      yield* login.Email.start({ email: bob })

      yield* failsWith(other.login.Email.confirm({ code: yield* lastCode }), LoginExpiredError.make({}))
    }),
  )
})

const startEmail = (email: EmailAddress) =>
  openBrowser().pipe(Effect.flatMap(({ login }) => login.Email.start({ email })))

describe("tries", () => {
  appTest(
    "of the second step do not use those of the first",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* failsWith(confirmEmail(login, anna), TwoFactorRequiredError.make({}))

      yield* Effect.repeat(
        failsWith(login.Authenticator.confirm({ code: wrongAuthenticatorCode }), CodeInvalidError.make({})),
        { times: 9 },
      )
      yield* login.Authenticator.confirm({ code: authenticatorCode })
    }),
  )

  appTest(
    "at a code come back only with a new code",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* login.Email.start({ email: bob })
      yield* Effect.repeat(failsWith(login.Email.confirm({ code: wrongCode }), CodeInvalidError.make({})), {
        times: 4,
      })
      const error = yield* Effect.flip(login.Email.confirm({ code: yield* lastCode }))
      assert.isTrue(isTooManyTries(error))

      yield* confirmEmail(login, bob)
    }),
  )

  appTest(
    "stop more than 5 emails to one address, from any browser",
    Effect.gen(function* () {
      yield* Effect.repeat(startEmail(anna), { times: 4 })
      const refused = yield* Effect.flip(startEmail(anna))
      assert.isTrue(isTooManyTries(refused))
      yield* startEmail(bob)
      yield* TestClock.adjust("15 minutes")
      yield* startEmail(anna)
    }),
  )

  appTest(
    "of a second step belong to the person: a new login gives no new ones",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* failsWith(confirmEmail(login, anna), TwoFactorRequiredError.make({}))
      yield* Effect.repeat(
        failsWith(login.Authenticator.confirm({ code: wrongAuthenticatorCode }), CodeInvalidError.make({})),
        { times: 19 },
      )

      const other = yield* openBrowser()
      yield* failsWith(confirmEmail(other.login, anna), TwoFactorRequiredError.make({}))
      const error = yield* Effect.flip(other.login.Authenticator.confirm({ code: authenticatorCode }))
      assert(isTooManyTries(error))
    }),
  )

  appTest(
    "let 5 of 20 parallel guesses reach the handler",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      const { url } = yield* login.Linear.start()

      const errors = yield* Effect.forEach(
        Array.range(1, 20),
        () => Effect.flip(login.Linear.confirm({ state: linearState(url), code: "guess" })),
        { concurrency: 20 },
      )

      assert.lengthOf(Array.filter(errors, isTooManyTries), 15)

      const { linearCalls } = yield* World
      const calls = yield* Ref.get(linearCalls)
      assert.strictEqual(calls, 5)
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

      const pattern = /^__Host-login=([0-9a-f]{64}); Max-Age=900; Path=\/; HttpOnly; Secure; SameSite=Lax$/

      const first = yield* start
      const second = yield* start
      assert.match(first, pattern)
      assert.match(second, pattern)
      assert.notStrictEqual(first, second)
    }),
  )

  appTest(
    "are forgotten by the browser after the login",
    Effect.gen(function* () {
      const { login, cookies } = yield* openBrowser()
      yield* confirmEmail(login, bob)

      const kept = yield* Ref.get(cookies)
      assert.deepStrictEqual(
        Array.map(kept, ({ name }) => name),
        ["__Host-session"],
      )
    }),
  )

  it.effect("are not in the store, a log or a span", () => {
    const seen = MutableList.make<string>()

    const see = (value: Record.ReadonlyRecord<string, unknown>) =>
      MutableList.append(seen, Formatter.format(value))

    const recordingTracer = Tracer.make({
      span: (options) => new RecordedSpan(options, see),
    })

    return Effect.gen(function* () {
      const { login, cookies } = yield* openBrowser()
      yield* login.Email.start({ email: anna })
      const [cookie] = yield* Ref.get(cookies)
      const code = yield* lastCode
      yield* failsWith(login.Email.confirm({ code: wrongCode }), CodeInvalidError.make({}))
      yield* failsWith(login.Email.confirm({ code }), TwoFactorRequiredError.make({}))
      yield* failsWith(
        login.Authenticator.confirm({ code: wrongAuthenticatorCode }),
        CodeInvalidError.make({}),
      )

      const { stored } = yield* World
      const entries = yield* Ref.get(stored)
      see({ entries })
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
      yield* login.Email.start({ email: bob })
      const code = yield* lastCode

      const exits = yield* Effect.forEach(
        Array.range(1, 5),
        () => Effect.exit(login.Email.confirm({ code })),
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
        () => Effect.exit(login.Authenticator.confirm({ code: authenticatorCode })),
        { concurrency: 5 },
      )

      const { sessions } = yield* World
      const created = yield* Ref.get(sessions)
      assert.strictEqual(created, 1)
    }),
  )
})

describe("a broken", () => {
  appTest(
    "limiter or login store gives no session",
    Effect.gen(function* () {
      const { broken, sessions } = yield* World

      yield* Effect.forEach(
        ["limiter", "store"] as const,
        Effect.fnUntraced(function* (part) {
          const { login } = yield* openBrowser()
          yield* login.Email.start({ email: bob })
          const code = yield* lastCode
          yield* Ref.set(broken, part)
          const error = yield* Effect.flip(login.Email.confirm({ code }))
          assert.isTrue(isLoginUnavailable(error))
          yield* Ref.set(broken, "nothing")
        }),
        { concurrency: 1 },
      )

      const created = yield* Ref.get(sessions)
      assert.strictEqual(created, 0)
    }),
  )
})
