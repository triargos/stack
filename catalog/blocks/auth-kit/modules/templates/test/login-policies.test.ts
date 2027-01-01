import { assert, it } from "@effect/vitest"
import { Authenticated, CurrentLogin, EmailAddress } from "@repo/auth-kit/login"
import type { User } from "@repo/contract/identity"
import {
  AllowedDomainPolicy,
  DomainNotAllowedHttpError,
  RegistrationClosedHttpError,
  RegistrationPolicy,
} from "@repo/contract/login-policies"
import { UserId } from "@repo/domain/user"
import { Array, ConfigProvider, Context, DateTime, Effect, Layer, Option, Schema, String } from "effect"
import { HttpServerRequest } from "effect/http"
import { AllowedDomainPolicyLayer, RegistrationPolicyLayerNoDeps } from "../src/login/login-policy-layers.ts"
import { UserService } from "../src/user/application/user-service.ts"

const grace: User = { id: UserId.make("grace"), email: "grace@example.com", name: "Grace" }

const Users = Layer.succeed(
  UserService,
  UserService.of({
    findById: () => Effect.succeedNone,
    findByEmail: (email) =>
      Effect.succeed(String.startsWith("grace@")(email) ? Option.some(grace) : Option.none()),
    findOrCreate: () => Effect.succeed(grace),
  }),
)

const PoliciesLayer = Layer.merge(AllowedDomainPolicyLayer, RegistrationPolicyLayerNoDeps).pipe(
  Layer.provide(Users),
)

const logIn = Effect.fn("logIn")(function* (
  address: string,
  settings: { readonly LOGIN_EMAIL_DOMAINS: string; readonly REGISTRATION: string },
) {
  const email = yield* Schema.decodeEffect(EmailAddress)(address)
  const at = yield* DateTime.now

  const login = CurrentLogin.of({
    email,
    authentications: [Authenticated.make({ method: "Email", email, details: {}, at })],
  })

  const policies = yield* PoliciesLayer.pipe(
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(settings))),
    Layer.build,
  )

  yield* Effect.andThen(
    Context.get(policies, AllowedDomainPolicy).check,
    Context.get(policies, RegistrationPolicy).check,
  ).pipe(
    Effect.provideService(CurrentLogin, login),
    Effect.provideService(
      HttpServerRequest.HttpServerRequest,
      HttpServerRequest.fromWeb(new Request("https://app.example/login")),
    ),
  )
})

it.effect("registers anyone while registration is open, and only users log in once it is closed", () =>
  Effect.gen(function* () {
    const closed = { LOGIN_EMAIL_DOMAINS: "*", REGISTRATION: "closed" }

    yield* logIn("ada@example.com", { LOGIN_EMAIL_DOMAINS: "*", REGISTRATION: "open" })
    yield* logIn("grace@example.com", closed)

    const refusal = yield* Effect.flip(logIn("ada@example.com", closed))
    assert.deepStrictEqual(refusal, RegistrationClosedHttpError.make({}))
  }),
)

it.effect("lets in the domains it lists, users of others no longer", () =>
  Effect.gen(function* () {
    const settings = { LOGIN_EMAIL_DOMAINS: "example.org,example.com", REGISTRATION: "open" }
    yield* logIn("Ada@Example.com", settings)

    const refusals = yield* Effect.forEach(
      ["grace@evil.example", "ada@sub.example.com", "ada@evilexample.com"],
      (address) => Effect.flip(logIn(address, settings)),
      { concurrency: 1 },
    )

    const refusal = DomainNotAllowedHttpError.make({})
    assert.deepStrictEqual(refusals, [refusal, refusal, refusal])
  }),
)

it.effect("does not start without settings, or with a domain it cannot match", () =>
  Effect.gen(function* () {
    const attempts = [
      { LOGIN_EMAIL_DOMAINS: "", REGISTRATION: "open" },
      { LOGIN_EMAIL_DOMAINS: "@example.com", REGISTRATION: "open" },
      { LOGIN_EMAIL_DOMAINS: "example.com", REGISTRATION: "" },
    ]

    const refusals = yield* Effect.forEach(
      attempts,
      (settings) => Effect.flip(logIn("ada@example.com", settings)),
      { concurrency: 1 },
    )

    assert.deepStrictEqual(
      Array.map(refusals, ({ _tag }) => _tag),
      ["ConfigError", "ConfigError", "ConfigError"],
    )
  }),
)
