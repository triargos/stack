import { Array, Context, DateTime, type Effect, Option, pipe, Schema } from "effect"
import { Authenticated, Login } from "./login.ts"

/** Someone sent a code or the like, right or wrong. After a right one comes `Authenticated`. */
export const AuthenticationAttempted = Schema.TaggedStruct("AuthenticationAttempted", {
  method: Schema.String,
  at: Schema.DateTimeUtcFromString,
})

/** The end. Written just before the session is created, so that two requests cannot both create one. */
export const SessionCreated = Schema.TaggedStruct("SessionCreated", { at: Schema.DateTimeUtcFromString })

export const LoginStep = Schema.Union([AuthenticationAttempted, Authenticated, SessionCreated])

export type LoginStep = typeof LoginStep.Type

/** All that happened since someone started to log in. Steps are added, and never changed. */
export const LoginProcess = Schema.Struct({
  id: Schema.String,
  method: Schema.String,
  /** What `start` remembered for `confirm`, such as the code that was sent. */
  challenge: Schema.Json,
  startedAt: Schema.DateTimeUtcFromString,
  steps: Schema.Array(LoginStep),
})

export type LoginProcess = typeof LoginProcess.Type

/** None until the first method has authenticated the person. */
export const findLogin = ({ steps }: LoginProcess): Option.Option<Login> => {
  const authentications = Array.filter(steps, Schema.is(Authenticated))

  return Array.isReadonlyArrayNonEmpty(authentications)
    ? Option.some(Login.make({ email: authentications[0].email, authentications }))
    : Option.none()
}

/** Each authentication gives new attempts, for a second factor. */
export const countAuthenticationAttempts = ({ steps }: LoginProcess): number =>
  pipe(steps, Array.reverse, Array.takeWhile(Schema.is(AuthenticationAttempted)), Array.length)

/** The first authentication gives new time, for a second factor. */
export const getLoginExpiration = (loginProcess: LoginProcess): DateTime.Utc =>
  findLogin(loginProcess).pipe(
    Option.match({
      onNone: () => loginProcess.startedAt,
      onSome: ({ authentications: [first] }) => first.at,
    }),
    DateTime.addDuration("15 minutes"),
  )

export class LoginProcessRepository extends Context.Service<
  LoginProcessRepository,
  {
    createLoginProcess(loginProcess: LoginProcess): Effect.Effect<void>
    /** Parallel requests add their steps one after the other. None when the process is unknown or has its `SessionCreated`. */
    appendLoginStep(loginProcessId: string, step: LoginStep): Effect.Effect<Option.Option<LoginProcess>>
  }
>()("@repo/auth-kit/login-process/LoginProcessRepository") {}
