import type { EmailAddress } from "@repo/domain/email-address"
import { EmailDomain, Registration, requireLoginAllowed } from "@repo/domain/login-policy"
import { UserRepository } from "@repo/domain/user-repository"
import { Config, Context, Effect, Layer } from "effect"
import { DrizzleUserRepositoryLayer } from "../infrastructure/drizzle-user-repository.ts"

/**
 * Who may log in and who becomes a user, for every login method: `LOGIN_EMAIL_DOMAINS` and `REGISTRATION`. Neither has
 * a default, so an app is never open to everyone by accident.
 */
export class UserService extends Context.Service<UserService>()(
  "@repo/modules/user/application/user-service/UserService",
  {
    make: Effect.gen(function* () {
      const users = yield* UserRepository

      const policy = yield* Config.all({
        emailDomains: Config.Array(EmailDomain, "LOGIN_EMAIL_DOMAINS"),
        registration: Config.schema(Registration, "REGISTRATION"),
      })

      const requireAllowed = Effect.fn("UserService.requireLoginAllowed")(function* (email: EmailAddress) {
        const userId = yield* users.findUserIdByEmail({ email })
        yield* Effect.fromResult(requireLoginAllowed({ policy, email, userId }))
      })

      return {
        requireLoginAllowed: requireAllowed,

        /** The one way to a user. Only for an address its owner has confirmed; a first login creates the user. */
        findOrRegisterUser: Effect.fn("UserService.findOrRegisterUser")(function* (email: EmailAddress) {
          yield* requireAllowed(email)

          return yield* users.findOrInsertUserByEmail({ email })
        }),
      }
    }),
  },
) {}

export const UserServiceLayerNoDeps = Layer.effect(UserService, UserService.make)

export const UserServiceLayer = UserServiceLayerNoDeps.pipe(Layer.provide(DrizzleUserRepositoryLayer))
