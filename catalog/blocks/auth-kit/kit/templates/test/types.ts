/** Compiled by `pnpm typecheck`, never run: what an app author may not write, and the types the author sees. */
import { Config, Effect, Layer, type Option, Schema } from "effect"
import type { SecureRandom } from "effect/crypto"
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
import { LinearLogin } from "../examples/linear-login.ts"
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
import type { LoginExpiredError, RateLimitExceededError } from "../src/login-error.ts"
import type { MethodLayer } from "../src/auth-method.ts"
import type { PolicyLayer } from "../src/auth-policy.ts"

declare const client: HttpApiClient.ForApi<typeof Api>

declare const email: EmailAddress

declare const code: LoginCode

// The errors of every step, exactly.
type Endpoints<Name extends keyof (typeof Api)["groups"]> = (typeof Api)["groups"][Name]["endpoints"]

type ConfirmErrors =
  | CodeInvalidError
  | DomainNotAllowedError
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

// An authenticator cannot start a login.
expectTypeOf<keyof Endpoints<"Login.Authenticator">>().toEqualTypeOf<"confirm">()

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
AuthMethod.secondFactorLayer(AuthenticatorLogin, { confirm: () => DomainNotAllowedError.make({}) })

// @ts-expect-error -- it has no start
AuthMethod.secondFactorLayer(AuthenticatorLogin, { start: () => Effect.void, confirm: () => Effect.void })

// @ts-expect-error -- a policy reads its config when the app starts, not at a login
// oxlint-disable-next-line effecttsgo/missing-effect-error, typescript/no-unsafe-class-instance-assignment -- the same mistake, reported three times.
AuthPolicy.layer(TwoFactorPolicy, () => Effect.asVoid(Config.String("DOMAIN")))

// What a handler asks for is what its layer needs.
expectTypeOf<Needs<typeof EmailLoginLayer>>().toEqualTypeOf<
  EmailService | SecureRandom.SecureRandom | RateLimiter.RateLimiter
>()

expectTypeOf<Needs<typeof AuthenticatorLoginLayer>>().toEqualTypeOf<AuthenticatorService>()

expectTypeOf<Needs<typeof TwoFactorPolicyLayer>>().toEqualTypeOf<AuthenticatorService>()

expectTypeOf<Needs<typeof LoginServiceLayer>>().toEqualTypeOf<UserService | SessionService>()

// Only a method that starts a login can go without knowing who it is.
const StartsWithCurrentLogin = AuthMethod.layer(LinearLogin, {
  challenge: LinearChallenge,
  start: () => Effect.flatMap(CurrentLogin, startLinear),
  confirm: confirmLinear,
})

expectTypeOf<Extract<Needs<typeof StartsWithCurrentLogin>, CurrentLogin>>().toEqualTypeOf<CurrentLogin>()

AuthMethod.layer(LinearLogin, {
  // @ts-expect-error -- a challenge is saved as it is, so it is JSON
  challenge: Schema.Struct({ state: Schema.String, sentAt: Schema.DateTimeUtc }),
  start: startLinear,
  confirm: () => Effect.succeed({ email, workspaceId: "" }),
})

AuthMethod.layer(LinearLogin, {
  challenge: Schema.Struct({ state: Schema.String, verifier: Schema.String }),
  // @ts-expect-error -- `verifier` is missing
  start: startLinear,
  confirm: confirmLinear,
})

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

const linear = findAuthentication(found, LinearLogin)

expectTypeOf<Option.Option.Value<typeof linear>["workspaceId"]>().toEqualTypeOf<string>()

// A forgotten layer is a compile error that names it.
type Needs<L> = L extends Layer.Layer<infer _A, infer _E, infer R> ? R : never

type Everything =
  | LoginService
  | MethodLayer<"Email">
  | MethodLayer<"Linear">
  | MethodLayer<"Authenticator">
  | PolicyLayer<"AllowedDomain">
  | PolicyLayer<"TwoFactor">
  | LoginProcessRepository
  | RateLimiter.RateLimiter

const HttpApiHandlers = AuthFlow.layerHttpApi(LoginService, Api)

expectTypeOf<Needs<typeof HttpApiHandlers>>().toEqualTypeOf<Everything>()

const WithoutTwoFactor = Layer.provide(HttpApiHandlers, [AllowedDomainPolicyLayer])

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
