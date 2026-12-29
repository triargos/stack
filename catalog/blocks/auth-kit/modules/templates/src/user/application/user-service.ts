import type { EmailAddress } from "@repo/auth-kit/login"
import { Array, Config, Context, Effect, Layer, Option, Schema, String } from "effect"
import { DrizzleUserRepositoryLayer } from "../infrastructure/drizzle-user-repository.ts"
import { UserRepository } from "./user-repository.ts"

const EmailDomain = Schema.String.check(
  Schema.isPattern(/^(\*|[a-z0-9-]+(\.[a-z0-9-]+)+)$/, {
    message: "Expected a domain such as example.com, in lower case, or *",
  }),
)

const Registration = Schema.Literals(["open", "closed"])

export class DomainNotAllowedError extends Schema.TaggedError<
  DomainNotAllowedError,
  { readonly brand: unique symbol }
>()("DomainNotAllowedError", {}) {}

export class RegistrationClosedError extends Schema.TaggedError<
  RegistrationClosedError,
  { readonly brand: unique symbol }
>()("RegistrationClosedError", {}) {}

export class UserService extends Context.Service<UserService>()(
  "@repo/modules/user/application/user-service/UserService",
  {
    make: Effect.gen(function* () {
      const repository = yield* UserRepository
      const domains = yield* Config.Array(EmailDomain, "LOGIN_EMAIL_DOMAINS")
      const registration = yield* Config.schema(Registration, "REGISTRATION")

      return {
        ...repository,

        requireAllowedDomain: Effect.fn("UserService.requireAllowedDomain")(function* (email: EmailAddress) {
          const isAllowed =
            Array.contains(domains, "*") || Array.contains(domains, String.replace(email, /^.*@/, ""))

          return yield* isAllowed ? Effect.void : DomainNotAllowedError.make({})
        }),

        requireRegistration: Effect.fn("UserService.requireRegistration")(function* (email: EmailAddress) {
          const user = yield* repository.findByEmail(email)
          const isAllowed = registration === "open" || Option.isSome(user)

          return yield* isAllowed ? Effect.void : RegistrationClosedError.make({})
        }),
      }
    }),
  },
) {}

export const UserServiceLayerNoDeps = Layer.effect(UserService, UserService.make)

export const UserServiceLayer = UserServiceLayerNoDeps.pipe(Layer.provide(DrizzleUserRepositoryLayer))
