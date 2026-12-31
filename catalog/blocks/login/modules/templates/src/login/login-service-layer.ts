import { LoginService } from "@repo/contract/login-service"
import { Effect, Layer } from "effect"
import { PostgresRateLimiterLayer } from "./infrastructure/postgres-rate-limiter.ts"
import { SessionService } from "../session/application/session-service.ts"
import { BetterAuthSessionServiceLayer } from "../session/infrastructure/better-auth-session-service.ts"
import { TwoFactorLoginLayer, TwoFactorPolicyLayer } from "../two-factor/two-factor-login-layer.ts"
import { UserService, UserServiceLayer } from "../user/application/user-service.ts"
import { EmailLoginLayer } from "./email-login-layer.ts"
import { DrizzleLoginProcessRepositoryLayer } from "./infrastructure/drizzle-login-process-repository.ts"
import {
  AllowedDomainPolicyLayer,
  RegistrationPolicyLayer,
  SamePersonPolicyLayer,
} from "./login-policy-layers.ts"

export const LoginServiceLayerNoDeps = Layer.effect(
  LoginService,
  Effect.gen(function* () {
    const users = yield* UserService
    const sessions = yield* SessionService

    return {
      onSuccess: Effect.fnUntraced(function* (login) {
        const { id: userId } = yield* users.findOrCreate(login.email)
        yield* sessions.create({ userId, login })
      }),
    }
  }),
)

export const LoginServiceLayer = Layer.mergeAll(
  LoginServiceLayerNoDeps.pipe(Layer.provide([UserServiceLayer, BetterAuthSessionServiceLayer])),
  EmailLoginLayer,
  TwoFactorLoginLayer,
  SamePersonPolicyLayer,
  AllowedDomainPolicyLayer,
  RegistrationPolicyLayer,
  TwoFactorPolicyLayer,
  DrizzleLoginProcessRepositoryLayer,
  PostgresRateLimiterLayer,
)
