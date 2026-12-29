import { Context, Effect, Layer } from "effect"
import { HttpApiMiddleware } from "effect/http-api"
import type { AnyError } from "./auth-method.ts"
import { capture } from "./capture.ts"
import { CurrentLogin, type Login } from "./login.ts"

/** Comes from the layer of the policy called `Name`. */
export interface PolicyLayer<Name extends string> {
  readonly policy: Name
}

type Check<E> = { readonly check: Effect.Effect<void, E, CurrentLogin> }

export interface Require<Name extends string, E extends AnyError> {
  readonly requires: Name
  readonly "~effect/http-api/HttpApiMiddleware": {
    readonly provides: never
    readonly requires: CurrentLogin
    readonly error: ReadonlyArray<E>
    readonly clientError: never
    readonly requiredForClient: false
  }
}

const requireMiddleware = <Name extends string, E extends AnyError>(name: Name, error: ReadonlyArray<E>) =>
  HttpApiMiddleware.Service<Require<Name, E>, { requires: CurrentLogin }>()(
    `@repo/auth-kit/policy/${name}/Require`,
    { error },
  )

export interface AuthPolicy<Name extends string, E extends AnyError> extends Context.Service<
  PolicyLayer<Name>,
  Check<E["Type"]>
> {
  readonly policyName: Name
  readonly error: ReadonlyArray<E>
  /** For an endpoint behind `RequireLogin`: checks the login of its session. */
  readonly Require: ReturnType<typeof requireMiddleware<Name, E>>
}

export type AnyPolicy = Context.Key<PolicyLayer<string>, Check<AnyError["Type"]>> & {
  readonly policyName: string
  readonly error: ReadonlyArray<AnyError>
}

export const make = <const Name extends string, E extends AnyError>(
  name: Name,
  { error }: { readonly error: ReadonlyArray<E> },
): AuthPolicy<Name, E> =>
  Object.assign(Context.Service<PolicyLayer<Name>, Check<E["Type"]>>(`@repo/auth-kit/policy/${name}`), {
    policyName: name,
    error,
    Require: requireMiddleware(name, error),
  })

export const layer = <Name extends string, E extends AnyError, R>(
  policy: AuthPolicy<Name, E>,
  check: (login: Login) => Effect.Effect<void, NoInfer<E>["Type"], R>,
): Layer.Layer<PolicyLayer<Name> | Require<Name, E>, never, Exclude<R, CurrentLogin>> => {
  const RequireLayer = Layer.effect(
    policy.Require,
    policy.pipe(Effect.map((built) => (endpoint) => Effect.andThen(built.check, endpoint))),
  )

  const PolicyLayer = Layer.effect(
    policy,
    capture<CurrentLogin, R | CurrentLogin>().pipe(
      Effect.map((run) => ({ check: run(CurrentLogin.use(check)) })),
    ),
  )

  return RequireLayer.pipe(Layer.provideMerge(PolicyLayer))
}
