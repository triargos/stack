import { assert, it } from "@effect/vitest"
import { EmailAddress } from "@repo/auth-kit/login"
import type { User } from "@repo/contract/identity"
import { DomainNotAllowedError, RegistrationClosedError } from "@repo/contract/login-policies"
import { UserId } from "@repo/domain/user"
import { ConfigProvider, Context, Effect, Layer, Option, Schema, String } from "effect"
import { UserRepository } from "../src/user/application/user-repository.ts"
import { UserService, UserServiceLayerNoDeps } from "../src/user/application/user-service.ts"

const grace: User = { id: UserId.make("grace"), email: "grace@example.com", name: "Grace" }

const ada: User = { id: UserId.make("ada"), email: "ada@example.com", name: "Ada" }

const isGrace = String.startsWith("grace@")

const Users = Layer.succeed(
  UserRepository,
  UserRepository.of({
    findById: () => Effect.succeedNone,
    findByEmail: (email) => Effect.succeed(isGrace(email) ? Option.some(grace) : Option.none()),
    findOrCreate: (email) => Effect.succeed(isGrace(email) ? grace : ada),
  }),
)

const logIn = Effect.fn("logIn")(function* (
  address: string,
  settings: { readonly LOGIN_EMAIL_DOMAINS: string; readonly REGISTRATION: string },
) {
  const userService = yield* UserServiceLayerNoDeps.pipe(
    Layer.provide([Users, ConfigProvider.layer(ConfigProvider.fromUnknown(settings))]),
    Layer.build,
    Effect.map(Context.get(UserService)),
  )

  const email = yield* Schema.decodeEffect(EmailAddress)(address)

  yield* userService.requireAllowedDomain(email)
  yield* userService.requireRegistration(email)

  return yield* userService.findOrCreate(email)
})

it.effect("registers anyone while registration is open, and only users log in once it is closed", () =>
  Effect.gen(function* () {
    const open = { LOGIN_EMAIL_DOMAINS: "*", REGISTRATION: "open" }
    const closed = { LOGIN_EMAIL_DOMAINS: "*", REGISTRATION: "closed" }
    const registered = yield* logIn("ada@example.com", open)
    assert.strictEqual(registered, ada)
    const refusal = yield* Effect.flip(logIn("ada@example.com", closed))
    assert.deepStrictEqual(refusal, RegistrationClosedError.make({}))
    const user = yield* logIn("grace@example.com", closed)
    assert.strictEqual(user, grace)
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

    const refusal = DomainNotAllowedError.make({})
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

    yield* Effect.forEach(attempts, (settings) => Effect.flip(logIn("ada@example.com", settings)), {
      concurrency: 1,
    })
  }),
)
