import { type Cause, Context, Effect, Layer, Option, Record, Schema, Struct } from "effect"
import type { HttpServerRequest } from "effect/http"
import { HttpApiSchema } from "effect/http-api"
import type { RateLimiter } from "effect/persistence"
import { getLayerServices } from "./layer-services.ts"
import type { CurrentLogin, EmailAddress } from "./login.ts"
import { LoginExpiredError } from "./login-error.ts"

type Request = HttpServerRequest.HttpServerRequest

export type AnySchema = Schema.Codec<unknown, unknown>

export type AnyObject = Schema.Codec<object, unknown>

/** Is saved as it is. */
export type JsonObject = { readonly [key: string]: Schema.Json }

export type AnyDetails = Schema.Codec<JsonObject, Schema.Json> & { readonly fields: Schema.Struct.Fields }

export type AnyPayload = AnyObject["Type"]

export type AnyError = Schema.Codec<Cause.YieldableError, unknown>

/** Comes from the layer of the method called `Name`. */
export interface MethodLayer<Name extends string> {
  readonly method: Name
}

export interface Start<
  Payload extends AnyObject = AnyObject,
  Success extends AnySchema = AnySchema,
  E extends AnyError = AnyError,
> {
  readonly payload: Payload
  readonly success: Success
  readonly error: ReadonlyArray<E>
}

export interface Confirm<
  Payload extends AnyObject = AnyObject,
  Details extends AnyDetails = AnyDetails,
  E extends AnyError = AnyError,
> {
  readonly payload: Payload
  /** What `confirm` finds out besides the email address. */
  readonly details: Details
  readonly error: ReadonlyArray<E>
}

type HandlerError<S extends Start | Confirm> = S["error"][number]["Type"] | RateLimiter.RateLimiterError

type AnyHandlerError = HandlerError<Start>

type FirstFactorHandlers = {
  start(
    payload: AnyPayload,
  ): Effect.Effect<{ readonly challenge: Schema.Json; readonly success?: unknown }, AnyHandlerError, Request>
  confirm(
    payload: AnyPayload,
    challenge: Schema.Json,
  ): Effect.Effect<{ readonly email: EmailAddress; readonly details: Schema.Json }, AnyHandlerError, Request>
}

type SecondFactorHandlers = {
  confirm(payload: AnyPayload): Effect.Effect<void, AnyHandlerError, Request | CurrentLogin>
}

/** @effect-expect-leaking HttpServerRequest */
const handlersKey = <Name extends string, Handlers>(name: Name) =>
  Context.Service<MethodLayer<Name>, Handlers>(`@repo/auth-kit/method/${name}`)

/** Finds out who logs in: `start` keeps a challenge, and `confirm` compares it with what the person sends. */
export interface AuthMethod<Name extends string, S extends Start, C extends Confirm> {
  readonly name: Name
  readonly factor: "first"
  readonly start: S
  readonly confirm: C
  readonly handlers: Context.Key<MethodLayer<Name>, FirstFactorHandlers>
}

/** Confirms once more the person that a first factor has found out. */
export interface SecondFactor<Name extends string, C extends Confirm> {
  readonly name: Name
  readonly factor: "second"
  readonly confirm: C
  readonly handlers: Context.Key<MethodLayer<Name>, SecondFactorHandlers>
}

export type AnyFirstFactor = AuthMethod<string, Start, Confirm>

export type AnySecondFactor = SecondFactor<string, Confirm>

export type AnyMethod = AnyFirstFactor | AnySecondFactor

type NoFields = Schema.Struct<{}>

type ConfirmOptions<C extends Confirm> = Partial<C> & Pick<C, "payload">

export function make<
  const Name extends string,
  CP extends AnyObject,
  SP extends AnyObject = NoFields,
  SS extends AnySchema = HttpApiSchema.NoContent,
  SE extends AnyError = never,
  CC extends AnyDetails = NoFields,
  CE extends AnyError = never,
>(
  name: Name,
  options: {
    readonly start: Partial<Start<SP, SS, SE>>
    readonly confirm: ConfirmOptions<Confirm<CP, CC, CE>>
  },
): AuthMethod<Name, Start<SP, SS, SE>, Confirm<CP, CC, CE>>
export function make(
  name: string,
  { start, confirm }: { readonly start: Partial<Start>; readonly confirm: ConfirmOptions<Confirm> },
): AnyFirstFactor {
  return {
    name,
    factor: "first",
    start: { payload: Schema.Struct({}), success: HttpApiSchema.NoContent, error: [], ...start },
    confirm: { details: Schema.Struct({}), error: [], ...confirm },
    handlers: handlersKey(name),
  }
}

export const secondFactor = <const Name extends string, P extends AnyObject, E extends AnyError = never>(
  name: Name,
  { confirm }: { readonly confirm: { readonly payload: P; readonly error?: ReadonlyArray<E> } },
): SecondFactor<Name, Confirm<P, NoFields, E>> => ({
  name,
  factor: "second",
  confirm: { details: Schema.Struct({}), error: [], ...confirm },
  handlers: handlersKey(name),
})

type Started<Challenge, Success> = undefined extends Success
  ? { readonly challenge: Challenge; readonly success?: Success }
  : { readonly challenge: Challenge; readonly success: Success }

export const layer = <
  Name extends string,
  S extends Start,
  C extends Confirm,
  Challenge extends Schema.Json,
  R1 = never,
  R2 = never,
>(
  method: AuthMethod<Name, S, C>,
  handlers: {
    /** What the server remembers until `confirm`. */
    readonly challenge: Schema.Codec<Challenge, unknown>
    readonly start: (
      payload: S["payload"]["Type"],
    ) => Effect.Effect<Started<NoInfer<Challenge>, S["success"]["Type"]>, HandlerError<S>, R1>
    readonly confirm: (
      payload: C["payload"]["Type"],
      challenge: Challenge,
    ) => Effect.Effect<{ readonly email: EmailAddress } & C["details"]["Type"], HandlerError<C>, R2>
  },
): Layer.Layer<MethodLayer<Name>, never, Exclude<R1 | R2, Request>> =>
  Layer.effect(
    method.handlers,
    Effect.gen(function* () {
      const provideServices = yield* getLayerServices<Request, R1 | R2>()

      return {
        start: (payload) => provideServices(handlers.start(payload)),
        confirm: Effect.fnUntraced(function* (payload, json) {
          // A deploy may have changed the schema since the start.
          const challenge = yield* Effect.fromOption(
            Option.liftPredicate(json, Schema.is(handlers.challenge)),
            () => LoginExpiredError.make({}),
          )

          const found = yield* provideServices(handlers.confirm(payload, challenge))

          // Saves only what the method declares: a provider may answer with more, such as an access token.
          const details = Struct.pick(found, Record.keys(method.confirm.details.fields))

          return { email: found.email, details }
        }),
      }
    }),
  )

export const secondFactorLayer = <Name extends string, C extends Confirm, R = never>(
  method: SecondFactor<Name, C>,
  {
    confirm,
  }: { readonly confirm: (payload: C["payload"]["Type"]) => Effect.Effect<void, HandlerError<C>, R> },
): Layer.Layer<MethodLayer<Name>, never, Exclude<R, Request | CurrentLogin>> =>
  Layer.effect(
    method.handlers,
    getLayerServices<Request | CurrentLogin, R>().pipe(
      Effect.map((provideServices) => ({
        confirm: (payload: C["payload"]["Type"]) => provideServices(confirm(payload)),
      })),
    ),
  )
