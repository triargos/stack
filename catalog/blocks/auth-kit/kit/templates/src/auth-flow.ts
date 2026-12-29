import { Array, Context, Effect, Layer, type Schema, String, Struct } from "effect"
import type { HttpServerRequest } from "effect/http"
import {
  type HttpApi,
  HttpApiBuilder,
  HttpApiEndpoint,
  HttpApiGroup,
  type HttpApiSchema,
} from "effect/http-api"
import type { Persistence, RateLimiter } from "effect/persistence"
import { capture } from "./capture.ts"
import { CurrentLogin, type Login } from "./login.ts"
import { LoginExpiredError, TooManyTriesError } from "./login-error.ts"
import type { AnyError, AnyMethod, AnyPayload, AnySchema, MethodLayer, Start } from "./auth-method.ts"
import { PendingLogins, PendingLoginsLayer } from "./pending-logins.ts"
import type { AnyPolicy, PolicyLayer } from "./auth-policy.ts"

type Request = HttpServerRequest.HttpServerRequest

type FlowHandlers = { readonly onSuccess: (login: Login) => Effect.Effect<void, never, Request> }

type ConfirmError<M extends AnyMethod, P extends AnyPolicy> =
  | M["confirm"]["error"][number]
  | P["error"][number]
  | typeof LoginExpiredError
  | typeof TooManyTriesError

/** Only a second factor's start needs an earlier step, which can expire. */
type StartError<M> = M extends { readonly secondFactor: infer F; readonly start: infer S extends Start }
  ? S["error"][number] | typeof TooManyTriesError | (F extends true ? typeof LoginExpiredError : never)
  : never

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

// One member per name, so that a missing layer's error names that layer alone.
type MethodLayers<M extends AnyMethod> = M extends AnyMethod ? MethodLayer<M["name"]> : never

type PolicyLayers<P extends AnyPolicy> = P extends AnyPolicy ? PolicyLayer<P["policyName"]> : never

type HandlerServices<Self, M extends AnyMethod, P extends AnyPolicy> =
  | Self
  | MethodLayers<M>
  | PolicyLayers<P>
  | Persistence.Persistence
  | RateLimiter.RateLimiter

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

type LoginParts = {
  readonly methods: Array.NonEmptyReadonlyArray<AnyMethod>
  readonly policies: ReadonlyArray<AnyPolicy>
}

type WithPayload = { readonly payload: AnyPayload }

const groupOf = ({ name, secondFactor, start, confirm }: AnyMethod, policies: LoginParts["policies"]) => {
  const path = `/login/${String.kebabCase(name)}` as const
  const startErrors = secondFactor ? [TooManyTriesError, LoginExpiredError] : [TooManyTriesError]

  const confirmErrors: ReadonlyArray<AnyError> = [
    ...confirm.error,
    LoginExpiredError,
    TooManyTriesError,
    ...Array.flatMap(policies, ({ error }) => error),
  ]

  const confirmEndpoint = HttpApiEndpoint.post("confirm", `${path}/confirm`, {
    payload: confirm.payload,
    error: confirmErrors,
  })

  const endpoints =
    start === undefined
      ? ([confirmEndpoint] as const)
      : ([
          HttpApiEndpoint.post("start", path, { ...start, error: [...start.error, ...startErrors] }),
          confirmEndpoint,
        ] as const)

  return HttpApiGroup.make(`Login.${name}`).add(...endpoints)
}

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
      ...parts,
      groups: Array.map(parts.methods, (method) => groupOf(method, parts.policies)),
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
    capture<Request, R>().pipe(Effect.map((run) => ({ onSuccess: (login: Login) => run(onSuccess(login)) }))),
  )

type AnyFlow = LoginParts & Context.Key<FlowHandlers, FlowHandlers>

const handlersOf = (flow: AnyFlow, method: AnyMethod) =>
  Effect.gen(function* () {
    const methodHandlers = yield* method.handlers
    const { onSuccess } = yield* flow
    const pendingLogins = yield* PendingLogins
    const policies = yield* Effect.all(flow.policies, { concurrency: 1 })
    const methodNames = Array.map(flow.methods, ({ name }) => name)

    const confirm = Effect.fnUntraced(function* ({ payload }: WithPayload) {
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

    return { start: ({ payload }: WithPayload) => methodHandlers.start(payload), confirm }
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
): Layer.Layer<HttpApiGroup.ToService<ApiId, Group<M, P>>, never, HandlerServices<Self, M, P>>
export function layerHttpApi(
  flow: AnyFlow,
  api: HttpApi.HttpApi<string, ReturnType<typeof groupOf>>,
): object {
  return Layer.mergeAll(
    ...Array.map(flow.methods, (method) =>
      HttpApiBuilder.group(api, `Login.${method.name}`, (group) =>
        Effect.map(handlersOf(flow, method), (handlers) =>
          group.handleAll(
            Struct.pick(handlers, method.start === undefined ? ["confirm"] : ["start", "confirm"]),
          ),
        ),
      ),
    ),
  ).pipe(Layer.provide(PendingLoginsLayer))
}
