import { assert, it } from "@effect/vitest"
import { EmailAddress } from "@repo/domain/email-address"
import { UserId } from "@repo/domain/user"
import { EmailDomainNotAllowedError, RegistrationClosedError } from "@repo/domain/user-error"
import { UserRepository } from "@repo/domain/user-repository"
import { ConfigProvider, Context, Effect, Layer, Option, Schema, String } from "effect"
import { UserService, UserServiceLayerNoDeps } from "../src/user/application/user-service.ts"

const grace = UserId.make("grace")

const ada = UserId.make("ada")

const isGrace = String.startsWith("grace@")

/** Grace is a user; anyone else becomes Ada. */
const Users = Layer.succeed(
  UserRepository,
  UserRepository.of({
    findUserIdByEmail: ({ email }) => Effect.succeed(isGrace(email) ? Option.some(grace) : Option.none()),
    findOrInsertUserByEmail: ({ email }) => Effect.succeed(isGrace(email) ? grace : ada),
  }),
)

/** Logs `address` in under the given settings. */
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

  return yield* userService.findOrRegisterUser(email)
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

    const refusal = EmailDomainNotAllowedError.make({})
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
