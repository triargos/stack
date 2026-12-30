import { type Cause, Context, Effect, Layer, Record, Schema } from "effect"
import type { HttpServerRequest } from "effect/http"
import { HttpApiSchema } from "effect/http-api"
import type { RateLimiter } from "effect/persistence"
import type { CurrentLogin, EmailAddress } from "./login.ts"
import { LoginExpiredError } from "./login-error.ts"

type Request = HttpServerRequest.HttpServerRequest

export type AnySchema = Schema.Codec<unknown, unknown>

export type AnyObject = Schema.Codec<object, unknown>

export type AnyDetails = AnyObject & { readonly fields: Schema.Struct.Fields }

export type AnyPayload = AnyObject["Type"]

export type AnyError = Schema.Codec<Cause.YieldableError, unknown>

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
  readonly details: Details
  readonly error: ReadonlyArray<E>
}

type HandlerError<S extends Start | Confirm> = S["error"][number]["Type"] | RateLimiter.RateLimiterError

type AnyHandlerError = HandlerError<Start>

type FirstFactorService = {
  start(
    payload: AnyPayload,
  ): Effect.Effect<{ readonly challenge: Schema.Json; readonly success?: unknown }, AnyHandlerError, Request>
  confirm(
    payload: AnyPayload,
    challenge: Schema.Json,
  ): Effect.Effect<{ readonly email: EmailAddress; readonly details: Schema.Json }, AnyHandlerError, Request>
}

type SecondFactorService = {
  confirm(payload: AnyPayload): Effect.Effect<void, AnyHandlerError, Request | CurrentLogin>
}

/** @effect-expect-leaking HttpServerRequest */
const handlersKey = <Name extends string, Service>(name: Name) =>
  Context.Service<MethodLayer<Name>, Service>(`@repo/auth-kit/method/${name}`)

export interface AuthMethod<Name extends string, S extends Start, C extends Confirm> {
  readonly name: Name
  readonly factor: "first"
  readonly start: S
  readonly confirm: C
  readonly handlers: Context.Key<MethodLayer<Name>, FirstFactorService>
}

export interface SecondFactor<Name extends string, C extends Confirm> {
  readonly name: Name
  readonly factor: "second"
  readonly confirm: C
  readonly handlers: Context.Key<MethodLayer<Name>, SecondFactorService>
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

/** What `layer` needs from a method: `Handlers<typeof EmailLogin, typeof EmailChallenge>`. */
export type Handlers<M extends AnyFirstFactor, Challenge extends AnySchema> = {
  readonly start: (
    payload: M["start"]["payload"]["Type"],
  ) => Effect.Effect<
    Started<Challenge["Type"], M["start"]["success"]["Type"]>,
    HandlerError<M["start"]>,
    Request
  >
  readonly confirm: (
    payload: M["confirm"]["payload"]["Type"],
    challenge: Challenge["Type"],
  ) => Effect.Effect<
    { readonly email: EmailAddress } & M["confirm"]["details"]["Type"],
    HandlerError<M["confirm"]>,
    Request
  >
}

/** What `secondFactorLayer` needs from a method: `SecondFactorHandlers<typeof TwoFactorLogin>`. */
export type SecondFactorHandlers<M extends AnySecondFactor> = {
  readonly confirm: (
    payload: M["confirm"]["payload"]["Type"],
  ) => Effect.Effect<void, HandlerError<M["confirm"]>, Request | CurrentLogin>
}

export const layer = <
  Name extends string,
  S extends Start,
  C extends Confirm,
  Challenge extends AnySchema,
  LayerError = never,
  R = never,
>(
  method: AuthMethod<Name, S, C>,
  challengeSchema: Challenge,
  handlers: Effect.Effect<Handlers<AuthMethod<Name, S, C>, Challenge>, LayerError, R>,
) => {
  const ChallengeJson = Schema.toCodecJson(challengeSchema)
  const DetailsJson = Schema.toCodecJson(method.confirm.details)

  return Layer.effect(
    method.handlers,
    Effect.gen(function* () {
      const { start, confirm } = yield* handlers

      return {
        start: Effect.fnUntraced(function* (payload) {
          const { challenge, success } = yield* start(payload)

          return { challenge: yield* Effect.orDie(Schema.encodeEffect(ChallengeJson)(challenge)), success }
        }),
        confirm: Effect.fnUntraced(function* (payload, savedChallenge) {
          const challenge = yield* Schema.decodeEffect(ChallengeJson)(savedChallenge).pipe(
            Effect.catchTag("SchemaError", () => LoginExpiredError.make({})),
          )

          const found = yield* confirm(payload, challenge)

          // A provider may answer with more, such as an access token, and a schema without fields lets all of it through.
          const declared = Record.filter(found, (_, key) => Record.has(method.confirm.details.fields, key))
          const details = yield* Effect.orDie(Schema.encodeEffect(DetailsJson)(declared))

          return { email: found.email, details }
        }),
      }
    }),
  )
}

export const secondFactorLayer = <Name extends string, C extends Confirm, LayerError = never, R = never>(
  method: SecondFactor<Name, C>,
  handlers: Effect.Effect<SecondFactorHandlers<SecondFactor<Name, C>>, LayerError, R>,
) => Layer.effect(method.handlers, handlers)
