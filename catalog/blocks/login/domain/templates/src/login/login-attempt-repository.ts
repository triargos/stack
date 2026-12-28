import { Context, type DateTime, type Effect } from "effect"
import type { LoginAttempt, LoginAttemptId } from "./login-attempt.ts"
import type { LoginAttemptExpiredError, LoginAttemptLimitExceededError } from "./login-error.ts"

export class LoginAttemptRepository extends Context.Service<
  LoginAttemptRepository,
  {
    insertLoginAttempt(input: {
      readonly after: LoginAttempt
      readonly now: DateTime.Utc
    }): Effect.Effect<void, LoginAttemptLimitExceededError>
    /** Before anyone looks at the code: parallel guesses are counted too. */
    takeLoginAttemptTry(input: {
      readonly loginAttemptId: LoginAttemptId
      readonly now: DateTime.Utc
    }): Effect.Effect<LoginAttempt, LoginAttemptExpiredError>
    finishLoginAttempt(input: {
      readonly loginAttemptId: LoginAttemptId
    }): Effect.Effect<void, LoginAttemptExpiredError>
  }
>()("@repo/domain/login/login-attempt-repository/LoginAttemptRepository") {}
