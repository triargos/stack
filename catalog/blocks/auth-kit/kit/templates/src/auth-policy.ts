import { Context, Effect, Layer } from "effect"
import { HttpApiMiddleware } from "effect/http-api"
import type { AnyError } from "./auth-method.ts"
import { getLayerServices } from "./layer-services.ts"
import { CurrentLogin, type Login } from "./login.ts"

/** Comes from the layer of the policy called `Name`. */
export interface PolicyLayer<Name extends string> {
  readonly policy: Name
}

export type PolicyCheck<E = AnyError["Type"]> = {
  readonly check: Effect.Effect<void, E, CurrentLogin>
}

const requireMiddleware = <Name extends string, E extends AnyError>(name: Name, error: ReadonlyArray<E>) => {
  class Require extends HttpApiMiddleware.Service<Require, { requires: CurrentLogin }>()(
    `@repo/auth-kit/policy/${name}/Require`,
    { error },
  ) {}

  return Require
}

export interface AuthPolicy<Name extends string, E extends AnyError> extends Context.Service<
  PolicyLayer<Name>,
  PolicyCheck<E["Type"]>
> {
  readonly error: ReadonlyArray<E>
  /** For an endpoint behind `RequireLogin`: checks the login of its session. */
  readonly Require: ReturnType<typeof requireMiddleware<Name, E>>
}

export type AnyPolicy = Context.Key<PolicyLayer<string>, PolicyCheck> & {
  readonly error: ReadonlyArray<AnyError>
}

export const make = <const Name extends string, E extends AnyError>(
  name: Name,
  { error }: { readonly error: ReadonlyArray<E> },
): AuthPolicy<Name, E> =>
  Object.assign(Context.Service<PolicyLayer<Name>, PolicyCheck<E["Type"]>>(`@repo/auth-kit/policy/${name}`), {
    error,
    Require: requireMiddleware(name, error),
  })

export const layer = <Name extends string, E extends AnyError, R>(
  policy: AuthPolicy<Name, E>,
  check: (login: Login) => Effect.Effect<void, NoInfer<E>["Type"], R>,
) => {
  const RequireLayer = Layer.effect(
    policy.Require,
    policy.pipe(Effect.map((built) => (endpoint) => Effect.andThen(built.check, endpoint))),
  )

  const PolicyLayer = Layer.effect(
    policy,
    getLayerServices<CurrentLogin, R | CurrentLogin>().pipe(
      Effect.map((provideServices) => ({ check: provideServices(CurrentLogin.use(check)) })),
    ),
  )

  return RequireLayer.pipe(Layer.provideMerge(PolicyLayer))
}
