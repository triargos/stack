import { assert, describe } from "@effect/vitest"
import { Array, Effect, Ref } from "effect"
import { TestClock } from "effect/testing"
import { LoginNotRecentError, TwoFactorRequiredError } from "../examples/policies.ts"
import { NotLoggedInError } from "../src/login-error.ts"
import { anna, appTest, authenticatorCode, bob, confirmEmail, failsWith, openBrowser, World } from "./app.ts"

describe("a session", () => {
  appTest(
    "gives an endpoint the app's user and the login",
    Effect.gen(function* () {
      const { login, account } = yield* openBrowser()
      yield* failsWith(account.me(), NotLoggedInError.make({}))

      yield* failsWith(confirmEmail(login, anna), TwoFactorRequiredError.make({}))
      yield* failsWith(account.me(), NotLoggedInError.make({}))

      yield* login.Authenticator.confirm({ payload: { code: authenticatorCode } })

      const me = yield* account.me()
      assert.deepStrictEqual(me, {
        user: { id: `user of ${anna}`, email: anna, role: "admin", tenant: "acme" },
        authenticatedWith: ["Email", "Authenticator"],
      })
    }),
  )

  appTest(
    "ends as soon as its user is gone",
    Effect.gen(function* () {
      const { login, account } = yield* openBrowser()
      yield* confirmEmail(login, bob)
      yield* account.me()

      const { users } = yield* World
      yield* Ref.set(users, Array.empty())

      yield* failsWith(account.me(), NotLoggedInError.make({}))
    }),
  )

  appTest(
    "passes a policy on the login for as long as the login is recent",
    Effect.gen(function* () {
      const { login, account } = yield* openBrowser()
      yield* failsWith(account.deleteAccount(), NotLoggedInError.make({}))

      yield* confirmEmail(login, bob)
      yield* account.deleteAccount()

      yield* TestClock.adjust("11 minutes")
      yield* failsWith(account.deleteAccount(), LoginNotRecentError.make({ email: bob }))
      yield* account.me()
    }),
  )

  appTest(
    "can be ended, alone or with every other one of the same user",
    Effect.gen(function* () {
      const laptop = yield* openBrowser()
      const phone = yield* openBrowser()
      const tablet = yield* openBrowser()
      const stranger = yield* openBrowser()

      yield* Effect.forEach([laptop, phone, tablet], ({ login }) => confirmEmail(login, bob), {
        concurrency: 1,
      })

      yield* failsWith(confirmEmail(stranger.login, anna), TwoFactorRequiredError.make({}))
      yield* stranger.login.Authenticator.confirm({ payload: { code: authenticatorCode } })

      yield* tablet.account.logOut()
      yield* failsWith(tablet.account.me(), NotLoggedInError.make({}))
      yield* phone.account.me()

      yield* laptop.account.logOutOthers()
      yield* failsWith(phone.account.me(), NotLoggedInError.make({}))
      yield* laptop.account.me()
      yield* stranger.account.me()
    }),
  )
})
