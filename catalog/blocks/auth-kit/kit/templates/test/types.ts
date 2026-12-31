/** Compiled by `pnpm typecheck`, never run: what an app author may not write, and the types the author sees. */
import { Config, Effect, Layer, type Option, Schema } from "effect"
import type { SecureRandom } from "effect/crypto"
import type { HttpClient } from "effect/http"
import type { HttpServerRequest } from "effect/http"
import { HttpApi, type HttpApiClient, type HttpApiEndpoint } from "effect/http-api"
import { expectTypeOf } from "vitest"
import type { RateLimiter } from "effect/persistence"
import type { LoginProcessRepository } from "../src/login-process.ts"
import { Api, LoginService, LoginServiceLayer } from "../examples/login-service.ts"
import type { SessionService, UserService } from "../examples/session-service.ts"
import {
  AuthenticatorLogin,
  AuthenticatorLoginLayer,
  type AuthenticatorService,
} from "../examples/authenticator-login.ts"
import { EmailLoginLayer, type EmailNotSentError, type EmailService } from "../examples/email-login.ts"
import type { LoginCode } from "../examples/login-code.ts"
import type { GithubLogin } from "../examples/github-login.ts"
import {
  LinearLogin,
  type LinearLoginLayer,
  LinearWorkspacePolicyLayer,
  type WorkspaceNotAllowedError,
} from "../examples/linear-login.ts"
import {
  AllowedDomainPolicyLayer,
  DomainNotAllowedError,
  TwoFactorPolicy,
  TwoFactorPolicyLayer,
  type TwoFactorRequiredError,
} from "../examples/policies.ts"
import * as AuthFlow from "../src/auth-flow.ts"
import * as AuthMethod from "../src/auth-method.ts"
import * as AuthPolicy from "../src/auth-policy.ts"
import { CurrentLogin, type EmailAddress, type Login, findAuthentication } from "../src/login.ts"
import type { CodeInvalidError } from "../examples/code-invalid-error.ts"
import type {
  EmailNotVerifiedError,
  LoginExpiredError,
  OAuthLoginFailedError,
  RateLimitExceededError,
} from "../src/login-error.ts"
import * as OAuthLogin from "../src/oauth-login.ts"
import type { MethodLayer } from "../src/auth-method.ts"
import type { PolicyLayer } from "../src/auth-policy.ts"

declare const client: HttpApiClient.ForApi<typeof Api>

declare const email: EmailAddress

declare const code: LoginCode

type Endpoints<Name extends keyof (typeof Api)["groups"]> = (typeof Api)["groups"][Name]["endpoints"]

type ConfirmErrors =
  | CodeInvalidError
  | DomainNotAllowedError
  | WorkspaceNotAllowedError
  | TwoFactorRequiredError
  | LoginExpiredError
  | RateLimitExceededError

expectTypeOf<HttpApiEndpoint.Errors<Endpoints<"Login.Email">["confirm"]>>().toEqualTypeOf<ConfirmErrors>()

expectTypeOf<
  HttpApiEndpoint.Errors<Endpoints<"Login.Authenticator">["confirm"]>
>().toEqualTypeOf<ConfirmErrors>()

expectTypeOf<HttpApiEndpoint.Errors<Endpoints<"Login.Email">["start"]>>().toEqualTypeOf<
  EmailNotSentError | RateLimitExceededError
>()

expectTypeOf<
  HttpApiEndpoint.Errors<Endpoints<"Login.Linear">["start"]>
>().toEqualTypeOf<RateLimitExceededError>()

export const refusedCalls = [
  // @ts-expect-error -- the payload declares another field
  client["Login.Email"].confirm({ payload: { kode: code } }),
  // @ts-expect-error -- nobody validated this code
  client["Login.Email"].confirm({ payload: { code: "12345678" } }),
  // @ts-expect-error -- the payload is missing
  client["Login.Email"].start(),
]

expectTypeOf<keyof Endpoints<"Login.Authenticator">>().toEqualTypeOf<"confirm">()

const LinearChallenge = Schema.Struct({ state: Schema.String })

const startLinear = () => Effect.succeed({ challenge: { state: "" }, success: { url: "" } })

const confirmLinear = () => Effect.succeed({ email, workspaceId: "" })

AuthMethod.layer(
  LinearLogin,
  LinearChallenge,
  Effect.succeed({
    start: startLinear,
    confirm: (payload, challenge) => {
      expectTypeOf<typeof payload>().toEqualTypeOf<{ readonly state: string; readonly code: string }>()
      expectTypeOf<typeof challenge>().toEqualTypeOf<{ readonly state: string }>()

      return confirmLinear()
    },
  }),
)

type LinearHandlers = AuthMethod.Handlers<typeof LinearLogin, typeof LinearChallenge>

export const refusedHandlers = {
  start: [
    // @ts-expect-error -- the declared `success` is missing
    () => Effect.succeed({ challenge: { state: "" } }),
    // @ts-expect-error -- `state` is missing in the challenge
    () => Effect.succeed({ challenge: {}, success: { url: "" } }),
    // @ts-expect-error -- nobody is logged in yet
    // oxlint-disable-next-line effecttsgo/missing-effect-context -- the same mistake, reported twice.
    () => Effect.flatMap(CurrentLogin, startLinear),
  ] satisfies ReadonlyArray<LinearHandlers["start"]>,
  confirm: [
    // @ts-expect-error -- the declared `workspaceId` is missing
    () => Effect.succeed({ email }),
  ] satisfies ReadonlyArray<LinearHandlers["confirm"]>,
  secondFactor: {
    // @ts-expect-error -- an error that the method does not declare
    // @effect-diagnostics-next-line missingEffectError:off -- the same mistake, reported twice.
    confirm: () => DomainNotAllowedError.make({}),
  } satisfies AuthMethod.SecondFactorHandlers<typeof AuthenticatorLogin>,
}

const readsConfigAtLogin = () => Effect.asVoid(Config.String("DOMAIN"))

// @ts-expect-error -- a policy reads its config when the app starts, not at a login
// oxlint-disable-next-line effecttsgo/missing-effect-error -- the same mistake, reported twice.
AuthPolicy.layer(TwoFactorPolicy, Effect.succeed(readsConfigAtLogin))

expectTypeOf<Needs<typeof EmailLoginLayer>>().toEqualTypeOf<
  EmailService | SecureRandom.SecureRandom | RateLimiter.RateLimiter
>()

expectTypeOf<Needs<typeof AuthenticatorLoginLayer>>().toEqualTypeOf<AuthenticatorService>()

expectTypeOf<Needs<typeof TwoFactorPolicyLayer>>().toEqualTypeOf<AuthenticatorService>()

expectTypeOf<Needs<typeof LoginServiceLayer>>().toEqualTypeOf<UserService | SessionService>()

expectTypeOf<(typeof GithubLogin)["confirm"]["error"][number]["Type"]>().toEqualTypeOf<
  OAuthLoginFailedError | EmailNotVerifiedError
>()

expectTypeOf<Needs<typeof LinearLoginLayer>>().toEqualTypeOf<
  SecureRandom.SecureRandom | HttpClient.HttpClient
>()

declare const provider: Effect.Effect<OAuthLogin.OAuthProvider<unknown, unknown>>

// @ts-expect-error -- the declared `workspaceId` is missing
OAuthLogin.layer(LinearLogin, { provider, identify: OAuthLogin.verifiedEmail })

// @ts-expect-error -- `payload` takes a Schema.Struct, not its fields
AuthMethod.make("Fields", { confirm: { payload: { code: Schema.String } } })

// @ts-expect-error -- only a second factor can go without a start
AuthMethod.make("NoStart", { confirm: { payload: Schema.Struct({}) } })

// @ts-expect-error -- a misspelled option
AuthMethod.make("Typo", { confirm: { payload: Schema.Struct({}), errors: [] } })

// @ts-expect-error -- a misspelled option of the start
AuthMethod.make("StartTypo", { start: { errors: [] }, confirm: { payload: Schema.Struct({}) } })

declare const found: Login

const linear = findAuthentication(found, LinearLogin)

expectTypeOf<Option.Option.Value<Effect.Success<typeof linear>>["workspaceId"]>().toEqualTypeOf<string>()

type Needs<L> = L extends Layer.Layer<infer _A, infer _E, infer R> ? R : never

type Everything =
  | LoginService
  | MethodLayer<"Email">
  | MethodLayer<"Github">
  | MethodLayer<"Linear">
  | MethodLayer<"Authenticator">
  | PolicyLayer<"AllowedDomain">
  | PolicyLayer<"LinearWorkspace">
  | PolicyLayer<"TwoFactor">
  | LoginProcessRepository
  | RateLimiter.RateLimiter

const HttpApiHandlers = AuthFlow.layerHttpApi(LoginService, Api)

expectTypeOf<Needs<typeof HttpApiHandlers>>().toEqualTypeOf<Everything>()

const WithoutTwoFactor = Layer.provide(HttpApiHandlers, [
  AllowedDomainPolicyLayer,
  LinearWorkspacePolicyLayer,
])

expectTypeOf<Extract<Needs<typeof WithoutTwoFactor>, PolicyLayer<string>>>().toEqualTypeOf<
  PolicyLayer<"TwoFactor">
>()

// @ts-expect-error -- an Api without the login's endpoints
AuthFlow.layerHttpApi(LoginService, HttpApi.make("api"))

const twoFactorCheck = Effect.flatMap(TwoFactorPolicy, ({ check }) => check)

expectTypeOf<Effect.Error<typeof twoFactorCheck>>().toEqualTypeOf<TwoFactorRequiredError>()

expectTypeOf<Effect.Services<typeof twoFactorCheck>>().toEqualTypeOf<
  CurrentLogin | HttpServerRequest.HttpServerRequest | PolicyLayer<"TwoFactor">
>()
