import { Array, Context, Effect, Layer, Record, Schema, String, Struct } from "effect"
import { HttpClient, type HttpServerRequest } from "effect/http"
import {
  HttpApi,
  HttpApiBuilder,
  HttpApiClient,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiSchema,
} from "effect/http-api"
import type { Persistence, RateLimiter } from "effect/persistence"
import { Rpc, RpcClient, RpcGroup, RpcServer } from "effect/rpc"
import { capture } from "./handler.ts"
import { CurrentLogin, type Login } from "./login.ts"
import { LoginExpiredError, LoginUnavailableError, TooManyTriesError } from "./login-error.ts"
import type { AnyError, AnyMethod, AnyPayload, AnySchema, MethodLayer, Start } from "./auth-method.ts"
import { PendingLogins, PendingLoginsLayer } from "./pending-logins.ts"
import type { AnyPolicy, PolicyLayer } from "./auth-policy.ts"

/** Comes from the layer of the flow called `Name`. */
export interface FlowLayer<Name extends string> {
  readonly flow: Name
}

type Request = HttpServerRequest.HttpServerRequest

type FlowHandlers = { readonly onSuccess: (login: Login) => Effect.Effect<void, never, Request> }

type ConfirmError<M extends AnyMethod, P extends AnyPolicy> =
  | M["confirm"]["error"][number]
  | P["error"][number]
  | typeof LoginExpiredError
  | typeof TooManyTriesError

type Call<Payload, Success, Error> = {} extends Payload
  ? (payload?: Payload) => Effect.Effect<Success, Error | LoginUnavailableError>
  : (payload: Payload) => Effect.Effect<Success, Error | LoginUnavailableError>

/** Only a second factor's start needs an earlier step, which can expire. */
type StartError<M> = M extends { readonly secondFactor: infer F; readonly start: infer S extends Start }
  ? S["error"][number] | typeof TooManyTriesError | (F extends true ? typeof LoginExpiredError : never)
  : never

type StartCall<M> = M extends { readonly start: infer S extends Start }
  ? {
      readonly start: Call<S["payload"]["Type"], S["success"]["Type"], StartError<M>["Type"]>
    }
  : {}

type LoginClient<M extends AnyMethod, P extends AnyPolicy> = {
  readonly [Method in M as Method["name"]]: StartCall<Method> & {
    readonly confirm: Call<Method["confirm"]["payload"]["Type"], void, ConfirmError<Method, P>["Type"]>
  }
}

type Endpoint<
  Name extends string,
  Payload extends AnySchema,
  Success extends AnySchema,
  Error extends AnyError,
> = HttpApiEndpoint.HttpApiEndpoint<
  Name,
  "POST",
  `/login/${string}`,
  never,
  never,
  Schema.toCodecJson<Payload>,
  never,
  Schema.toCodecJson<Success>,
  Schema.toCodecJson<Error>
>

type StartEndpoint<M> = M extends { readonly start: infer S extends Start }
  ? Endpoint<"start", S["payload"], S["success"], StartError<M>>
  : never

type Group<M extends AnyMethod, P extends AnyPolicy> = M extends AnyMethod
  ? HttpApiGroup.HttpApiGroup<
      `Login.${M["name"]}`,
      | StartEndpoint<M>
      | Endpoint<"confirm", M["confirm"]["payload"], HttpApiSchema.NoContent, ConfirmError<M, P>>
    >
  : never

type StartRpc<M extends AnyMethod> = M extends { readonly start: infer S extends Start }
  ? Rpc.Rpc<`Login.${M["name"]}.start`, S["payload"], S["success"], StartError<M>>
  : never

type Rpcs<M extends AnyMethod, P extends AnyPolicy> = M extends AnyMethod
  ? | StartRpc<M>
    | Rpc.Rpc<
        `Login.${M["name"]}.confirm`,
        M["confirm"]["payload"],
        HttpApiSchema.NoContent,
        ConfirmError<M, P>
      >
  : never

// One member per name, so that a missing layer's error names that layer alone.
type MethodLayers<M extends AnyMethod> = M extends AnyMethod ? MethodLayer<M["name"]> : never

type PolicyLayers<P extends AnyPolicy> = P extends AnyPolicy ? PolicyLayer<P["policyName"]> : never

type HandlerServices<Name extends string, M extends AnyMethod, P extends AnyPolicy> =
  | FlowLayer<Name>
  | MethodLayers<M>
  | PolicyLayers<P>
  | Persistence.Persistence
  | RateLimiter.RateLimiter

export interface AuthFlow<
  Self,
  Name extends string,
  M extends AnyMethod,
  P extends AnyPolicy,
> extends Context.ServiceClass<Self, Name, LoginClient<M, P>> {
  readonly flowName: Name
  readonly methods: Array.NonEmptyReadonlyArray<M>
  readonly policies: ReadonlyArray<P>
  /** For the app's own `HttpApi`: `.add(...LoginService.groups)`. */
  readonly groups: Array.NonEmptyReadonlyArray<Group<M, P>>
  readonly rpcs: RpcGroup.RpcGroup<Rpcs<M, P>>
}

type LoginParts = {
  readonly methods: Array.NonEmptyReadonlyArray<AnyMethod>
  readonly policies: ReadonlyArray<AnyPolicy>
}

type WithPayload = { readonly payload: AnyPayload }

type Send = (payload?: AnyPayload) => Effect.Effect<unknown, AnyError["Type"]>

type Step = Start & {
  readonly method: AnyMethod
  readonly name: "start" | "confirm"
  readonly path: `/login/${string}`
}

const rpcName = ({ method, name }: Step) => `Login.${method.name}.${name}` as const

const stepsOf = (method: AnyMethod, policies: LoginParts["policies"]): Array.NonEmptyReadonlyArray<Step> => {
  const { secondFactor, start, confirm } = method
  const startErrors = secondFactor ? [TooManyTriesError, LoginExpiredError] : [TooManyTriesError]
  const path = `/login/${String.kebabCase(method.name)}` as const

  const confirmStep: Step = {
    method,
    name: "confirm",
    path: `${path}/confirm`,
    payload: confirm.payload,
    success: HttpApiSchema.NoContent,
    error: [
      ...confirm.error,
      LoginExpiredError,
      TooManyTriesError,
      ...Array.flatMap(policies, ({ error }) => error),
    ],
  }

  return start === undefined
    ? [confirmStep]
    : [{ method, name: "start", path, ...start, error: [...start.error, ...startErrors] }, confirmStep]
}

const handlersKey = (name: string) =>
  Context.Service<FlowLayer<string>, FlowHandlers>(`@repo/auth-kit/flow/${name}`)

const groupsOf = ({ methods, policies }: LoginParts) =>
  Array.map(methods, (method) =>
    HttpApiGroup.make(`Login.${method.name}`).add(
      ...Array.map(stepsOf(method, policies), (step) => HttpApiEndpoint.post(step.name, step.path, step)),
    ),
  )

const httpApiOf = (parts: LoginParts) => HttpApi.make("login").add(...groupsOf(parts))

const allSteps = ({ methods, policies }: LoginParts) =>
  Array.flatMap(methods, (method) => stepsOf(method, policies))

const rpcsOf = (parts: LoginParts) =>
  RpcGroup.make(
    ...Array.map(allSteps(parts), (step) =>
      Rpc.make(rpcName(step), { ...step, error: Schema.Union(step.error) }),
    ),
  )

// TypeScript cannot follow the names through the loops above and below, so the precise types are stated here.
// The types and the behaviour meet in `test/`.
export function Service<Self>(): <
  const Name extends string,
  const Methods extends LoginParts["methods"],
  const Policies extends LoginParts["policies"],
>(
  name: Name,
  parts: { readonly methods: Methods; readonly policies: Policies },
) => AuthFlow<Self, Name, Methods[number], Policies[number]>
export function Service() {
  return (name: string, parts: LoginParts): object =>
    Object.assign(Context.Service<never, never>()(name), {
      flowName: name,
      ...parts,
      groups: groupsOf(parts),
      rpcs: rpcsOf(parts),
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
): Layer.Layer<FlowLayer<Name>, never, Exclude<R, Request>> =>
  Layer.effect(
    handlersKey(flow.flowName),
    Effect.map(capture<Request, R>(), (run) => ({ onSuccess: (login: Login) => run(onSuccess(login)) })),
  )

const handlersOf = (flow: LoginParts & { readonly flowName: string }, method: AnyMethod) =>
  Effect.gen(function* () {
    const methodHandlers = yield* method.handlers
    const { onSuccess } = yield* handlersKey(flow.flowName)
    const pendingLogins = yield* PendingLogins
    const policies = yield* Effect.all(flow.policies, { concurrency: 1 })
    const methodNames = Array.map(flow.methods, ({ name }) => name)

    const confirm = Effect.fnUntraced(function* (payload: AnyPayload) {
      const login = yield* methodHandlers.confirm(payload)

      const isOfFlow = Array.every(login.confirmations, ({ method: by }) => Array.contains(methodNames, by))
      yield* isOfFlow ? Effect.void : LoginExpiredError.make({})

      yield* Effect.forEach(policies, ({ check }) => check, { concurrency: 1, discard: true }).pipe(
        Effect.provideService(CurrentLogin, login),
      )
      yield* pendingLogins.claim("success")
      yield* pendingLogins.complete()
      yield* onSuccess(login)
    })

    return { start: (payload: AnyPayload) => methodHandlers.start(payload), confirm }
  })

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
): Layer.Layer<HttpApiGroup.ToService<ApiId, Group<M, P>>, never, HandlerServices<Name, M, P>>
export function layerHttpApi(
  flow: LoginParts & { readonly flowName: string },
  api: HttpApi.HttpApi<string, ReturnType<typeof groupsOf>[number]>,
): object {
  return Layer.mergeAll(
    ...Array.map(flow.methods, (method) =>
      HttpApiBuilder.group(api, `Login.${method.name}`, (group) =>
        Effect.map(handlersOf(flow, method), (handlers) =>
          group.handleAll(
            Struct.pick(
              {
                start: ({ payload }: WithPayload) => handlers.start(payload),
                confirm: ({ payload }: WithPayload) => handlers.confirm(payload),
              },
              Array.map(stepsOf(method, flow.policies), (step) => step.name),
            ),
          ),
        ),
      ),
    ),
  ).pipe(Layer.provide(PendingLoginsLayer))
}

export function layerRpc<Self, Name extends string, M extends AnyMethod, P extends AnyPolicy>(
  flow: AuthFlow<Self, Name, M, P>,
): Layer.Layer<Rpc.ToHandler<Rpcs<M, P>>, never, HandlerServices<Name, M, P>>
export function layerRpc(flow: LoginParts & { readonly flowName: string }): object {
  return RpcServer.layerHandlersHttp(
    rpcsOf(flow),
    Effect.forEach(
      allSteps(flow),
      (step) =>
        Effect.map(
          handlersOf(flow, step.method),
          (handlers) => [rpcName(step), handlers[step.name]] as const,
        ),
      { concurrency: 1 },
    ).pipe(Effect.map(Record.fromEntries)),
  ).pipe(Layer.provide(PendingLoginsLayer))
}

const clientFrom = (
  { methods, policies }: LoginParts,
  send: (step: Step, payload: AnyPayload) => Effect.Effect<unknown, AnyError["Type"]>,
) => {
  const callOf = (step: Step): Send => {
    const isDeclared = Schema.is(Schema.Union(step.error))

    return (payload = {}) =>
      send(step, payload).pipe(
        Effect.mapError((error) =>
          isDeclared(error) ? error : LoginUnavailableError.make({ cause: error }),
        ),
      )
  }

  return Record.fromIterableWith(methods, (method) => [
    method.name,
    Record.fromIterableWith(stepsOf(method, policies), (step) => [step.name, callOf(step)]),
  ])
}

const clientKey = ({ key }: { readonly key: string }) =>
  Context.Service<never, ReturnType<typeof clientFrom>>(key)

export function layerHttpApiClient<Self, Name extends string, M extends AnyMethod, P extends AnyPolicy>(
  flow: AuthFlow<Self, Name, M, P>,
): Layer.Layer<Self, never, HttpClient.HttpClient>
export function layerHttpApiClient(flow: LoginParts & { readonly key: string }): object {
  return Layer.effect(
    clientKey(flow),
    Effect.gen(function* () {
      const httpClient = yield* HttpClient.HttpClient
      const httpApi = httpApiOf(flow)

      return clientFrom(flow, (step, payload) =>
        HttpApiClient.endpoint(httpApi, {
          group: `Login.${step.method.name}`,
          endpoint: step.name,
          httpClient,
        }).pipe(Effect.flatMap((call) => call({ payload }))),
      )
    }),
  )
}

export function layerRpcClient<Self, Name extends string, M extends AnyMethod, P extends AnyPolicy>(
  flow: AuthFlow<Self, Name, M, P>,
): Layer.Layer<Self, never, RpcClient.Protocol>
export function layerRpcClient(flow: LoginParts & { readonly key: string }): object {
  return Layer.effect(
    clientKey(flow),
    Effect.gen(function* () {
      const client = yield* RpcClient.make(rpcsOf(flow), { flatten: true })

      return clientFrom(flow, (step, payload) => client(rpcName(step), payload))
    }),
  )
}
