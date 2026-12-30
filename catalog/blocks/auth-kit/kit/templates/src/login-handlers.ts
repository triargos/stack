import { DateTime, Effect, Option, type Schema } from "effect"
import { Digest, SecureRandom } from "effect/crypto"
import { HttpServerRequest } from "effect/http"
import { HttpApiBuilder, HttpApiSecurity } from "effect/http-api"
import type { AnyFirstFactor, AnyPayload, AnySecondFactor } from "./auth-method.ts"
import type { PolicyCheck } from "./auth-policy.ts"
import { Authenticated, CurrentLogin, type EmailAddress, type Login } from "./login.ts"
import { LoginExpiredError } from "./login-error.ts"
import {
  AuthenticationAttempted,
  countAuthenticationAttempts,
  getLoginExpiration,
  findLogin,
  LoginProcess,
  LoginProcessRepository,
  type LoginStep,
  SessionCreated,
} from "./login-process.ts"
import { catchRateLimitExceeded, loginRateLimits } from "./login-rate-limits.ts"

const MAX_ATTEMPTS = 5

const LoginCookie = HttpApiSecurity.apiKey({ in: "cookie", key: "__Host-login" })

type WithPayload = { readonly payload: AnyPayload }

/** What the server does when a browser starts or confirms a login. */
export const createLoginHandlers = Effect.fnUntraced(function* ({
  flowName,
  policies,
  onSuccess,
}: {
  readonly flowName: string
  readonly policies: ReadonlyArray<PolicyCheck>
  readonly onSuccess: (login: Login) => Effect.Effect<void, never, HttpServerRequest.HttpServerRequest>
}) {
  const loginProcesses = yield* LoginProcessRepository
  const { limitStarts, limitSecondFactor } = yield* loginRateLimits
  const digest = yield* Digest.Digest
  const secureRandom = yield* SecureRandom.SecureRandom

  /** The database has only the hash, so that nobody can take over a login by reading it. */
  const getLoginProcessId = (cookie: string) =>
    Effect.orDie(digest.digestHex(Digest.sha256, new TextEncoder().encode(`${flowName}/${cookie}`)))

  const appendLoginStep = Effect.fnUntraced(function* (loginProcessId: string, step: LoginStep) {
    const loginProcess = yield* loginProcesses.appendLoginStep(loginProcessId, step)

    return yield* Effect.fromOption(loginProcess, () => LoginExpiredError.make({}))
  })

  /** Before the method checks the answer, so that parallel guesses count too. */
  const recordAuthenticationAttempt = Effect.fnUntraced(function* (method: string) {
    const { cookies } = yield* HttpServerRequest.HttpServerRequest
    const loginProcessId = yield* getLoginProcessId(cookies[LoginCookie.key] ?? "")
    const now = yield* DateTime.now

    const loginProcess = yield* appendLoginStep(
      loginProcessId,
      AuthenticationAttempted.make({ method, at: now }),
    )

    const isOpen =
      countAuthenticationAttempts(loginProcess) <= MAX_ATTEMPTS &&
      DateTime.isLessThan(now, getLoginExpiration(loginProcess))

    return isOpen ? loginProcess : yield* LoginExpiredError.make({})
  })

  const checkPolicies = (login: Login) =>
    Effect.forEach(policies, ({ check }) => check, { concurrency: 1, discard: true }).pipe(
      Effect.provideService(CurrentLogin, login),
    )

  /** When a policy refuses, the login goes on: a second factor may be what is missing. */
  const completeAuthentication = Effect.fnUntraced(function* (
    loginProcessId: string,
    authentication: { readonly method: string; readonly email: EmailAddress; readonly details: Schema.Json },
  ) {
    const at = yield* DateTime.now
    const loginProcess = yield* appendLoginStep(loginProcessId, Authenticated.make({ ...authentication, at }))
    const login = yield* findLogin(loginProcess).pipe(Effect.fromOption, Effect.orDie)

    yield* checkPolicies(login)
    yield* appendLoginStep(loginProcessId, SessionCreated.make({ at }))
    yield* onSuccess(login)
  })

  const handleFirstFactor = ({ name, handlers }: AnyFirstFactor) =>
    Effect.map(handlers, (method) => ({
      start: Effect.fn(`${name}.start`)(function* ({ payload }: WithPayload) {
        yield* limitStarts
        const { challenge, success } = yield* method.start(payload)

        const cookie = yield* secureRandom.uuidV4()
        const id = yield* getLoginProcessId(cookie)
        const startedAt = yield* DateTime.now
        const loginProcess = LoginProcess.make({ id, method: name, challenge, startedAt, steps: [] })
        yield* loginProcesses.createLoginProcess(loginProcess)
        yield* HttpApiBuilder.securitySetCookie(LoginCookie, cookie, { sameSite: "lax", path: "/" })

        return success
      }, catchRateLimitExceeded),

      confirm: Effect.fn(`${name}.confirm`)(function* ({ payload }: WithPayload) {
        const loginProcess = yield* recordAuthenticationAttempt(name)
        const isAwaitingFirstFactor = loginProcess.method === name && Option.isNone(findLogin(loginProcess))
        yield* isAwaitingFirstFactor ? Effect.void : LoginExpiredError.make({})

        const { email, details } = yield* method.confirm(payload, loginProcess.challenge)
        yield* completeAuthentication(loginProcess.id, { method: name, email, details })
      }, catchRateLimitExceeded),
    }))

  const handleSecondFactor = ({ name, handlers }: AnySecondFactor) =>
    Effect.map(handlers, (method) => ({
      confirm: Effect.fn(`${name}.confirm`)(function* ({ payload }: WithPayload) {
        const loginProcess = yield* recordAuthenticationAttempt(name)
        const login = yield* Effect.fromOption(findLogin(loginProcess), () => LoginExpiredError.make({}))
        yield* limitSecondFactor(name, login.email)

        yield* method.confirm(payload).pipe(Effect.provideService(CurrentLogin, login))
        yield* completeAuthentication(loginProcess.id, { method: name, email: login.email, details: {} })
      }, catchRateLimitExceeded),
    }))

  return { handleFirstFactor, handleSecondFactor }
})
