import { Array, Context, DateTime, type Effect, Option, Schema } from "effect"
import { Authenticated, Login } from "./login.ts"

/** The end. Written just before the session is created, so that two requests cannot both create one. */
export const SessionCreated = Schema.TaggedStruct("SessionCreated", { at: Schema.DateTimeUtc })

export const LoginStep = Schema.Union([Authenticated, SessionCreated])

export type LoginStep = typeof LoginStep.Type

export const LoginProcess = Schema.Struct({
  id: Schema.String,
  method: Schema.String,
  challenge: Schema.Json,
  startedAt: Schema.DateTimeUtc,
  steps: Schema.Array(LoginStep),
})

export type LoginProcess = typeof LoginProcess.Type

export const findLogin = ({ steps }: LoginProcess): Option.Option<Login> => {
  const authentications = Array.filter(steps, Schema.is(Authenticated))

  return Array.isReadonlyArrayNonEmpty(authentications)
    ? Option.some(Login.make({ email: authentications[0].email, authentications }))
    : Option.none()
}

const getLoginExpiration = (loginProcess: LoginProcess): DateTime.Utc =>
  findLogin(loginProcess).pipe(
    Option.match({
      onNone: () => loginProcess.startedAt,
      onSome: ({ authentications: [first] }) => first.at,
    }),
    DateTime.addDuration("15 minutes"),
  )

/** 15 minutes for the first factor, and again from the first confirm for the second, until `SessionCreated`. */
export const isOpen =
  (now: DateTime.Utc) =>
  (loginProcess: LoginProcess): boolean =>
    !Array.some(loginProcess.steps, Schema.is(SessionCreated)) &&
    DateTime.isLessThan(now, getLoginExpiration(loginProcess))

export class LoginProcessRepository extends Context.Service<
  LoginProcessRepository,
  {
    createLoginProcess(loginProcess: LoginProcess): Effect.Effect<void>
    findLoginProcess(loginProcessId: string): Effect.Effect<Option.Option<LoginProcess>>
    /** Parallel requests add their steps one after the other. None when the process is unknown or has its `SessionCreated`. */
    appendLoginStep(loginProcessId: string, step: LoginStep): Effect.Effect<Option.Option<LoginProcess>>
  }
>()("@repo/auth-kit/login-process/LoginProcessRepository") {}
