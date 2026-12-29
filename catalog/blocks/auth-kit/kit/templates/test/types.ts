/** Compiled by `pnpm typecheck`, never run: what an app author may not write, and the types the author sees. */
import { Config, Effect, Layer, type Option, Schema } from "effect"
import type { SecureRandom } from "effect/crypto"
import type { HttpClient, HttpServerRequest } from "effect/http"
import { HttpApi } from "effect/http-api"
import { expectTypeOf } from "vitest"
import type { Persistence, RateLimiter } from "effect/persistence"
import { Api, LoginService, LoginServiceLayer } from "../examples/login-service.ts"
import {
  SessionService,
  SessionServiceLayer,
  CurrentUser,
  type User,
  type UserService,
} from "../examples/session-service.ts"
import {
  AuthenticatorLogin,
  AuthenticatorLoginLayer,
  type AuthenticatorService,
} from "../examples/authenticator-login.ts"
import { EmailLoginLayer, type EmailNotSentError, type EmailService } from "../examples/email-login.ts"
import type { LoginCode } from "../examples/login-code.ts"
import { LinearLogin } from "../examples/linear-login.ts"
import {
  AllowedDomainsPolicyLayer,
  type DomainNotAllowedError,
  NoAccountError,
  TwoFactorPolicy,
  TwoFactorPolicyLayer,
  type TwoFactorRequiredError,
} from "../examples/policies.ts"
import * as AuthFlow from "../src/auth-flow.ts"
import * as AuthMethod from "../src/auth-method.ts"
import * as AuthPolicy from "../src/auth-policy.ts"
import * as AuthSessions from "../src/auth-sessions.ts"
import { CurrentLogin, type EmailAddress, type Login } from "../src/login.ts"
import type { CodeInvalidError } from "../examples/code-invalid-error.ts"
import type {
  LoginExpiredError,
  LoginUnavailableError,
  NotLoggedInError,
  TooManyTriesError,
} from "../src/login-error.ts"
import type { FlowLayer } from "../src/auth-flow.ts"
import type { MethodLayer } from "../src/auth-method.ts"
import type { PolicyLayer } from "../src/auth-policy.ts"
import type { SessionStore } from "../src/auth-sessions.ts"

declare const login: LoginService["Service"]

declare const email: EmailAddress

declare const code: LoginCode

// The errors of every step, exactly.
type PolicyErrors = DomainNotAllowedError | TwoFactorRequiredError

type ConfirmErrors =
  | CodeInvalidError
  | PolicyErrors
  | LoginExpiredError
  | TooManyTriesError
  | LoginUnavailableError

expectTypeOf<Effect.Error<ReturnType<typeof login.Email.confirm>>>().toEqualTypeOf<ConfirmErrors>()

expectTypeOf<Effect.Error<ReturnType<typeof login.Authenticator.confirm>>>().toEqualTypeOf<ConfirmErrors>()

expectTypeOf<Effect.Error<ReturnType<typeof login.Email.start>>>().toEqualTypeOf<
  EmailNotSentError | TooManyTriesError | LoginUnavailableError
>()

expectTypeOf<Effect.Error<ReturnType<typeof login.Linear.start>>>().toEqualTypeOf<
  TooManyTriesError | LoginUnavailableError
>()

expectTypeOf<Effect.Success<ReturnType<typeof login.Linear.start>>>().toEqualTypeOf<{
  readonly url: string
}>()

expectTypeOf<Effect.Services<ReturnType<typeof login.Email.confirm>>>().toEqualTypeOf<never>()

expectTypeOf<Parameters<typeof login.Email.confirm>[0]>().toEqualTypeOf<{
  readonly code: LoginCode
}>()

export const refusedCalls = [
  // @ts-expect-error -- the payload declares another field
  login.Email.confirm({ kode: code }),
  // @ts-expect-error -- nobody validated this code
  login.Email.confirm({ code: "12345678" }),
  // @ts-expect-error -- the payload is missing
  login.Email.start(),
]

// An authenticator cannot start a login.
expectTypeOf<keyof typeof login.Authenticator>().toEqualTypeOf<"confirm">()

// What a handler gets and gives.
const LinearChallenge = Schema.Struct({ state: Schema.String })

const startLinear = () => Effect.succeed({ challenge: { state: "" }, success: { url: "" } })

const confirmLinear = () => Effect.succeed({ email, workspaceId: "" })

AuthMethod.layer(LinearLogin, {
  challenge: LinearChallenge,
  start: startLinear,
  confirm: (payload, challenge) => {
    expectTypeOf<typeof payload>().toEqualTypeOf<{ readonly state: string; readonly code: string }>()
    expectTypeOf<typeof challenge>().toEqualTypeOf<{ readonly state: string }>()

    return confirmLinear()
  },
})

AuthMethod.layer(LinearLogin, {
  challenge: LinearChallenge,
  // @ts-expect-error -- the declared `success` is missing
  start: () => Effect.succeed({ challenge: { state: "" } }),
  confirm: confirmLinear,
})

AuthMethod.layer(LinearLogin, {
  challenge: LinearChallenge,
  start: startLinear,
  // @ts-expect-error -- the declared `workspaceId` is missing
  confirm: () => Effect.succeed({ email }),
})

// @ts-expect-error -- an error that the method does not declare
// @effect-diagnostics-next-line missingEffectError:off -- the same mistake, reported twice.
AuthMethod.layer(AuthenticatorLogin, { confirm: () => NoAccountError.make({}) })

// @ts-expect-error -- it has no start
AuthMethod.layer(AuthenticatorLogin, { start: () => Effect.void, confirm: () => Effect.void })

// @ts-expect-error -- a policy reads its config when the app starts, not at a login
// oxlint-disable-next-line effecttsgo/missing-effect-error, typescript/no-unsafe-class-instance-assignment -- the same mistake, reported three times.
AuthPolicy.layer(TwoFactorPolicy, () => Effect.asVoid(Config.String("DOMAIN")))

// What a handler asks for is what its layer needs.
type Storage = Persistence.Persistence | RateLimiter.RateLimiter

expectTypeOf<Needs<typeof EmailLoginLayer>>().toEqualTypeOf<
  EmailService | SecureRandom.SecureRandom | Storage
>()

expectTypeOf<Needs<typeof AuthenticatorLoginLayer>>().toEqualTypeOf<AuthenticatorService | Storage>()

expectTypeOf<Needs<typeof TwoFactorPolicyLayer>>().toEqualTypeOf<AuthenticatorService>()

expectTypeOf<Needs<typeof LoginServiceLayer>>().toEqualTypeOf<UserService | SessionService>()

// Only a method that starts a login can go without knowing who it is.
const StartsWithCurrentLogin = AuthMethod.layer(LinearLogin, {
  challenge: LinearChallenge,
  start: () => Effect.flatMap(CurrentLogin, startLinear),
  confirm: confirmLinear,
})

expectTypeOf<Extract<Needs<typeof StartsWithCurrentLogin>, CurrentLogin>>().toEqualTypeOf<CurrentLogin>()

// @ts-expect-error -- `payload` takes a Schema.Struct, not its fields
AuthMethod.make("Fields", { confirm: { payload: { code: Schema.String } } })

// @ts-expect-error -- only a second factor can go without a start
AuthMethod.make("NoStart", { confirm: { payload: Schema.Struct({}) } })

// @ts-expect-error -- a misspelled option
AuthMethod.make("Typo", { confirm: { payload: Schema.Struct({}), errors: [] } })

// @ts-expect-error -- a misspelled option of the start
AuthMethod.make("StartTypo", { start: { errors: [] }, confirm: { payload: Schema.Struct({}) } })

// A login tells what a method found out, only for a method that finds something out.
declare const found: Login

const linear = found.get(LinearLogin)

expectTypeOf<Option.Option.Value<typeof linear>["workspaceId"]>().toEqualTypeOf<string>()

// A forgotten layer is a compile error that names it.
type Needs<L> = L extends Layer.Layer<infer _A, infer _E, infer R> ? R : never

type Everything =
  | FlowLayer<"LoginService">
  | MethodLayer<"Email">
  | MethodLayer<"Linear">
  | MethodLayer<"Authenticator">
  | PolicyLayer<"AllowedDomains">
  | PolicyLayer<"TwoFactor">
  | Persistence.Persistence
  | RateLimiter.RateLimiter

const RpcHandlers = AuthFlow.layerRpc(LoginService)

const HttpApiClientLayer = AuthFlow.layerHttpApiClient(LoginService)

const HttpApiHandlers = AuthFlow.layerHttpApi(LoginService, Api)

expectTypeOf<Needs<typeof HttpApiHandlers>>().toEqualTypeOf<Everything>()

expectTypeOf<Needs<typeof RpcHandlers>>().toEqualTypeOf<Everything>()

expectTypeOf<Needs<typeof HttpApiClientLayer>>().toEqualTypeOf<HttpClient.HttpClient>()

const WithoutTwoFactor = Layer.provide(HttpApiHandlers, [AllowedDomainsPolicyLayer])

expectTypeOf<Extract<Needs<typeof WithoutTwoFactor>, PolicyLayer<string>>>().toEqualTypeOf<
  PolicyLayer<"TwoFactor">
>()

// @ts-expect-error -- an Api without the login's endpoints
AuthFlow.layerHttpApi(LoginService, HttpApi.make("api"))

// A policy's errors, and nothing else.
const twoFactorCheck = Effect.flatMap(TwoFactorPolicy, ({ check }) => check)

expectTypeOf<Effect.Error<typeof twoFactorCheck>>().toEqualTypeOf<TwoFactorRequiredError>()

expectTypeOf<Effect.Services<typeof twoFactorCheck>>().toEqualTypeOf<
  CurrentLogin | PolicyLayer<"TwoFactor">
>()

// Sessions: the app's user comes through as it is.
const currentSession = Effect.flatMap(SessionService, ({ current }) =>
  Effect.flatMap(current, Effect.fromOption),
)

expectTypeOf<Effect.Success<typeof currentSession>>().toEqualTypeOf<{
  readonly user: User
  readonly login: Login
}>()

expectTypeOf<
  Extract<Effect.Services<typeof currentSession>, HttpServerRequest.HttpServerRequest>
>().toEqualTypeOf<HttpServerRequest.HttpServerRequest>()

expectTypeOf<Needs<typeof SessionServiceLayer>>().toEqualTypeOf<UserService | SessionStore>()

type AccountError = (typeof Api)["groups"]["account"]["endpoints"]["me"]["~Middleware"]

expectTypeOf<
  AccountError extends {
    readonly "~effect/http-api/HttpApiMiddleware": { readonly error: infer E extends Schema.Top }
  }
    ? E["Type"]
    : never
>().toEqualTypeOf<NotLoggedInError>()

// @ts-expect-error -- another user than CurrentUser holds
AuthSessions.layer(SessionService, { findUser: (id: string) => Effect.succeedSome({ id }) })

// @ts-expect-error -- `user` takes a service
export const WrongSessions = AuthSessions.Service<SessionService>()("Wrong", { user: Schema.String })

expectTypeOf<(typeof CurrentUser)["Service"]>().toEqualTypeOf<User>()
