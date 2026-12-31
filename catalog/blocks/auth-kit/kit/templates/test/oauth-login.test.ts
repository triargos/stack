import { assert, describe } from "@effect/vitest"
import { Array, Effect, MutableRef } from "effect"
import { LoginService } from "../examples/login-service.ts"
import { EmailNotVerifiedError, LoginExpiredError, OAuthLoginFailedError } from "../src/login-error.ts"
import * as OAuthLogin from "../src/oauth-login.ts"
import { appTest, bob, failsWith, openBrowser, stateIn, World } from "./app.ts"

describe("a login at GitHub", () => {
  appTest(
    "logs in the person with the verified address, once",
    Effect.gen(function* () {
      const { login, account } = yield* openBrowser()
      const { url } = yield* login.Github.start({ payload: {} })
      const { searchParams } = new URL(url)
      assert.strictEqual(searchParams.get("redirect_uri"), "https://app.test/login/github")
      assert.strictEqual(searchParams.get("code_challenge_method"), "S256")

      const payload = { code: "bob", state: stateIn(url) }
      yield* login.Github.confirm({ payload })
      const { user } = yield* account.me()
      assert.strictEqual(user.email, bob)
      yield* failsWith(login.Github.confirm({ payload }), LoginExpiredError.make({}))
    }),
  )

  appTest(
    "is refused with another state, and GitHub is not asked",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      yield* login.Github.start({ payload: {} })
      yield* failsWith(
        login.Github.confirm({ payload: { code: "bob", state: "forged" } }),
        OAuthLoginFailedError.make({}),
      )

      const { providerCalls } = yield* World
      assert.strictEqual(MutableRef.get(providerCalls), 0)
    }),
  )

  appTest(
    "is refused without a verified address, and when GitHub refuses the code",
    Effect.gen(function* () {
      const { login } = yield* openBrowser()
      const { url } = yield* login.Github.start({ payload: {} })
      const state = stateIn(url)
      yield* failsWith(
        login.Github.confirm({ payload: { code: "unverified", state } }),
        EmailNotVerifiedError.make({}),
      )
      yield* failsWith(
        login.Github.confirm({ payload: { code: "refused", state } }),
        OAuthLoginFailedError.make({}),
      )
    }),
  )
})

describe("a login in development", () => {
  appTest(
    "comes straight back with the person, and asks no provider",
    Effect.gen(function* () {
      const { admin, account } = yield* openBrowser()
      const { url } = yield* admin.Linear.start({ payload: {} })
      const { origin, pathname, searchParams } = new URL(url)
      assert.strictEqual(`${origin}${pathname}`, "https://app.test/login/linear")

      const code = searchParams.get("code") ?? ""
      yield* failsWith(
        admin.Linear.confirm({ payload: { code, state: "forged" } }),
        OAuthLoginFailedError.make({}),
      )
      yield* admin.Linear.confirm({ payload: { code, state: stateIn(url) } })
      const { user } = yield* account.me()
      assert.strictEqual(user.email, bob)

      const { providerCalls } = yield* World
      assert.strictEqual(MutableRef.get(providerCalls), 0)
    }),
  )
})

describe("fromFlow", () => {
  appTest(
    "finds the OAuth logins among the methods",
    Effect.sync(() => {
      const logins = OAuthLogin.fromFlow(LoginService)
      const found = Array.map(logins, ({ slug, title }) => ({ slug, title }))
      assert.deepStrictEqual(found, [
        { slug: "github", title: "GitHub" },
        { slug: "linear", title: "Linear" },
      ])
    }),
  )
})
