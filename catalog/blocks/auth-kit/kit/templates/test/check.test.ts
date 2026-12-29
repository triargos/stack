import { assert, layer } from "@effect/vitest"
import { ConfigProvider, DateTime, Effect, Layer, Option } from "effect"
import { type User, UserService } from "../examples/session-service.ts"
import { AuthenticatorService } from "../examples/authenticator-login.ts"
import { LinearLogin } from "../examples/linear-login.ts"
import {
  AllowedDomainsPolicyLayer,
  ExistingUsersPolicy,
  ExistingUsersPolicyLayer,
  NoAccountError,
  TwoFactorPolicy,
  TwoFactorPolicyLayer,
  TwoFactorRequiredError,
} from "../examples/policies.ts"
import { CurrentLogin, type EmailAddress, Login } from "../src/login.ts"
import { anna, bob, failsWith } from "./app.ts"

const annaLogin = (method: string) =>
  Effect.map(DateTime.now, (at) =>
    Login.make({ email: anna, confirmations: [{ method, at, details: { workspaceId: "our-workspace" } }] }),
  )

const annaUser: User = { id: "1", email: anna, role: "member", tenant: "acme" }

const findAnna = (email: EmailAddress) =>
  Effect.succeed(email === anna ? Option.some(annaUser) : Option.none())

const PoliciesLayer = Layer.mergeAll(
  AllowedDomainsPolicyLayer,
  TwoFactorPolicyLayer,
  ExistingUsersPolicyLayer,
).pipe(
  Layer.provide([
    Layer.succeed(AuthenticatorService, {
      isEnabled: (email) => Effect.succeed(email === anna),
      acceptsCode: () => Effect.succeed(false),
    }),
    Layer.succeed(UserService, {
      findById: () => Effect.succeedNone,
      findByEmail: findAnna,
      findOrCreate: () => Effect.succeed(annaUser),
    }),
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        LOGIN_EMAIL_DOMAINS: "example.com",
        LOGIN_LINEAR_WORKSPACE_ID: "our-workspace",
      }),
    ),
  ]),
)

layer(PoliciesLayer)("outside the login", (it) => {
  it.effect("one policy can be checked for a login", () =>
    Effect.gen(function* () {
      const linearOnly = yield* annaLogin("Linear")

      yield* failsWith(
        TwoFactorPolicy.pipe(
          Effect.flatMap(({ check }) => check),
          Effect.provideService(CurrentLogin, linearOnly),
        ),
        TwoFactorRequiredError.make({}),
      )
    }),
  )

  it.effect("a policy can ask the app for the user", () =>
    Effect.gen(function* () {
      const login = yield* annaLogin("Email")
      const stranger = Login.make({ email: bob, confirmations: login.confirmations })

      yield* ExistingUsersPolicy.pipe(
        Effect.flatMap(({ check }) => check),
        Effect.provideService(CurrentLogin, login),
      )
      yield* failsWith(
        ExistingUsersPolicy.pipe(
          Effect.flatMap(({ check }) => check),
          Effect.provideService(CurrentLogin, stranger),
        ),
        NoAccountError.make({}),
      )
    }),
  )

  it.effect("a login tells what a method found out, and when", () =>
    Effect.gen(function* () {
      const login = yield* annaLogin("Linear")
      const linear = yield* Effect.fromOption(login.get(LinearLogin))

      assert.strictEqual(linear.workspaceId, "our-workspace")
      const now = yield* DateTime.now
      assert.deepStrictEqual(linear.at, now)
    }),
  )
})
