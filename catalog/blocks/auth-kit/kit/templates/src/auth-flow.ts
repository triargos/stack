import { Array, Context, Effect, Layer, type Schema, String } from "effect"
import { Digest, SecureRandom } from "effect/crypto"
import type { HttpServerRequest } from "effect/http"
import {
  type HttpApi,
  HttpApiBuilder,
  HttpApiEndpoint,
  HttpApiGroup,
  type HttpApiSchema,
} from "effect/http-api"
import type { RateLimiter } from "effect/persistence"
import type { AnyError, AnyFirstFactor, AnyMethod, AnySchema, AnySecondFactor, Start } from "./auth-method.ts"
import type { AnyPolicy } from "./auth-policy.ts"
import { getLayerServices } from "./layer-services.ts"
import type { Login } from "./login.ts"
import { LoginExpiredError, RateLimitExceededError } from "./login-error.ts"
import { createLoginHandlers } from "./login-handlers.ts"
import type { LoginProcessRepository } from "./login-process.ts"

type Request = HttpServerRequest.HttpServerRequest

type Endpoint<
  Name extends string,
  Payload extends AnySchema,
  Success extends AnySchema,
  E extends AnyError,
> = HttpApiEndpoint.HttpApiEndpoint<
  Name,
  "POST",
  `/login/${string}`,
  never,
  never,
  Schema.toCodecJson<Payload>,
  never,
  Schema.toCodecJson<Success>,
  Schema.toCodecJson<E>
>

type StartEndpoint<S extends Start> = Endpoint<
  "start",
  S["payload"],
  S["success"],
  S["error"][number] | typeof RateLimitExceededError
>

type ConfirmEndpoint<M extends AnyMethod, P extends AnyPolicy> = Endpoint<
  "confirm",
  M["confirm"]["payload"],
  HttpApiSchema.NoContent,
  | M["confirm"]["error"][number]
  | P["error"][number]
  | typeof LoginExpiredError
  | typeof RateLimitExceededError
>

type Group<M extends AnyMethod, P extends AnyPolicy> = M extends AnyMethod
  ? HttpApiGroup.HttpApiGroup<
      `Login.${M["name"]}`,
      ConfirmEndpoint<M, P> | (M extends AnyFirstFactor ? StartEndpoint<M["start"]> : never)
    >
  : never

type FlowHandlers = { readonly onSuccess: (login: Login) => Effect.Effect<void, never, Request> }

type FlowParts = {
  readonly methods: Array.NonEmptyReadonlyArray<AnyMethod>
  readonly policies: ReadonlyArray<AnyPolicy>
}

export interface AuthFlow<
  Self,
  Name extends string,
  M extends AnyMethod,
  P extends AnyPolicy,
> extends Context.ServiceClass<Self, Name, FlowHandlers> {
  readonly methods: Array.NonEmptyReadonlyArray<M>
  readonly policies: ReadonlyArray<P>
  /** For the app's own `HttpApi`: `.add(...LoginService.groups)`. */
  readonly groups: Array.NonEmptyReadonlyArray<Group<M, P>>
}

const createConfirmEndpoint = ({ name, confirm }: AnyMethod, policies: ReadonlyArray<AnyPolicy>) => {
  const error: ReadonlyArray<AnyError> = [
    ...confirm.error,
    ...Array.flatMap(policies, (policy) => policy.error),
    LoginExpiredError,
    RateLimitExceededError,
  ]

  return HttpApiEndpoint.post("confirm", `/login/${String.kebabCase(name)}/confirm`, {
    payload: confirm.payload,
    error,
  })
}

const createFirstFactorGroup = (method: AnyFirstFactor, policies: ReadonlyArray<AnyPolicy>) => {
  const { payload, success, error } = method.start

  return HttpApiGroup.make(`Login.${method.name}`).add(
    HttpApiEndpoint.post("start", `/login/${String.kebabCase(method.name)}`, {
      payload,
      success,
      error: [...error, RateLimitExceededError],
    }),
    createConfirmEndpoint(method, policies),
  )
}

const createSecondFactorGroup = (method: AnySecondFactor, policies: ReadonlyArray<AnyPolicy>) =>
  HttpApiGroup.make(`Login.${method.name}`).add(createConfirmEndpoint(method, policies))

// TypeScript cannot follow the names through a loop, so `Group` states what the functions above return.
export function Service<Self>(): <
  const Name extends string,
  const Methods extends FlowParts["methods"],
  const Policies extends FlowParts["policies"],
>(
  name: Name,
  parts: { readonly methods: Methods; readonly policies: Policies },
) => AuthFlow<Self, Name, Methods[number], Policies[number]>
export function Service() {
  return (name: string, parts: FlowParts): object =>
    Object.assign(Context.Service<never, never>()(name), {
      ...parts,
      groups: Array.map(parts.methods, (method) =>
        method.factor === "first"
          ? createFirstFactorGroup(method, parts.policies)
          : createSecondFactorGroup(method, parts.policies),
      ),
    })
}

export const layer = <Self, Name extends string, M extends AnyMethod, P extends AnyPolicy, R>(
  flow: AuthFlow<Self, Name, M, P>,
  {
    onSuccess,
  }: {
    /** Runs once, after every policy has passed. */
    readonly onSuccess: (login: Login) => Effect.Effect<void, never, R>
  },
): Layer.Layer<Self, never, Exclude<R, Request>> =>
  Layer.effect(
    flow,
    getLayerServices<Request, R>().pipe(
      Effect.map((provideServices) => ({ onSuccess: (login: Login) => provideServices(onSuccess(login)) })),
    ),
  )

type FirstFactorApi = HttpApi.HttpApi<string, ReturnType<typeof createFirstFactorGroup>>

type SecondFactorApi = HttpApi.HttpApi<string, ReturnType<typeof createSecondFactorGroup>>

type AnyFlow = FlowParts & Context.Key<FlowHandlers, FlowHandlers>

export function layerHttpApi<
  Self,
  Name extends string,
  M extends AnyMethod,
  P extends AnyPolicy,
  ApiId extends string,
  Groups extends HttpApiGroup.Constraint,
>(
  flow: AuthFlow<Self, Name, M, P>,
  api: HttpApi.HttpApi<ApiId, Groups> & {
    readonly groups: { readonly [Id in Group<M, P>["identifier"]]: HttpApiGroup.Constraint }
  },
): Layer.Layer<
  HttpApiGroup.ToService<ApiId, Group<M, P>>,
  never,
  | Self
  | Context.Service.Identifier<M["handlers"]>
  | Context.Service.Identifier<P>
  | LoginProcessRepository
  | RateLimiter.RateLimiter
>
// Each kind of method has its own endpoints, so the API is typed once for each.
export function layerHttpApi<Api extends FirstFactorApi & SecondFactorApi>(flow: AnyFlow, api: Api): object {
  const firstFactorApi: FirstFactorApi = api
  const secondFactorApi: SecondFactorApi = api

  return Effect.gen(function* () {
    const { onSuccess } = yield* flow
    const policies = yield* Effect.all(flow.policies, { concurrency: 1 })

    const { handleFirstFactor, handleSecondFactor } = yield* createLoginHandlers({
      flowName: flow.key,
      policies,
      onSuccess,
    })

    const groups = Array.map(flow.methods, (method) =>
      method.factor === "first"
        ? HttpApiBuilder.group(firstFactorApi, `Login.${method.name}`, (group) =>
            Effect.map(handleFirstFactor(method), (handlers) => group.handleAll(handlers)),
          )
        : HttpApiBuilder.group(secondFactorApi, `Login.${method.name}`, (group) =>
            Effect.map(handleSecondFactor(method), (handlers) => group.handleAll(handlers)),
          ),
    )

    return Layer.mergeAll(...groups)
  }).pipe(Layer.unwrap, Layer.provide([Digest.layerWebCrypto, SecureRandom.layerWebCrypto]))
}
