import { type Cause, Context, Effect, Layer, Schema } from "effect"
import type { HttpServerRequest } from "effect/http"
import { HttpApiSchema } from "effect/http-api"
import { type Persistence, RateLimiter } from "effect/persistence"
import { capture } from "./handler.ts"
import { LOGIN_CONFIRMS, SECOND_FACTOR_CONFIRMS } from "./limits.ts"
import { CurrentLogin, type Login, LoginIdentity } from "./login.ts"
import { TooManyTriesError } from "./login-error.ts"
import { decodeSaved, PendingLogins, PendingLoginsLayer } from "./pending-logins.ts"

export type AnySchema = Schema.Codec<unknown, unknown>

export type AnyError = Schema.Codec<Cause.YieldableError, unknown>

type AnyStruct = Schema.Codec<object, unknown> & { readonly fields: Schema.Struct.Fields }

export type Start<
  P extends AnyStruct = AnyStruct,
  S extends AnySchema = AnySchema,
  E extends AnyError = AnyError,
> = {
  readonly payload: P
  readonly success: S
  readonly error: ReadonlyArray<E>
}

export type Confirm<
  P extends AnyStruct = AnyStruct,
  C extends AnyStruct = AnyStruct,
  E extends AnyError = AnyError,
> = {
  readonly payload: P
  readonly confirmation: C
  readonly error: ReadonlyArray<E>
}

export type AnyPayload = AnyStruct["Type"]

/** Comes from the layer of the method called `Name`. */
export interface MethodLayer<Name extends string> {
  readonly method: Name
}

type Request = HttpServerRequest.HttpServerRequest

// oxlint-disable-next-line enfect/prefer-option-over-null -- an author leaves `start` out; the types read it, which they cannot in an Option.
type OrNone<S> = S | undefined

type MethodHandlers = {
  start(payload: AnyPayload): Effect.Effect<unknown, AnyError["Type"], Request>
  confirm(payload: AnyPayload): Effect.Effect<Login, AnyError["Type"], Request>
}

type Handlers<Name extends string> = Context.Key<MethodLayer<Name>, MethodHandlers>

export type AnyMethod = {
  readonly name: string
  readonly secondFactor: boolean
  readonly start: OrNone<Start>
  readonly confirm: Confirm
  readonly handlers: Handlers<string>
}

/** Finds out who logs in. A second factor does not: it adds to what an earlier method has found out. */
export interface AuthMethod<
  Name extends string,
  SecondFactor extends boolean,
  S extends OrNone<Start>,
  C extends Confirm,
> {
  readonly name: Name
  readonly secondFactor: SecondFactor
  readonly start: S
  readonly confirm: C
  readonly handlers: Handlers<Name>
}

type HandlerError<S extends Start | Confirm> = S["error"][number]["Type"] | RateLimiter.RateLimiterError

type StartResult<Challenge, Success> = undefined extends Success
  ? { readonly challenge: Challenge; readonly success?: Success }
  : { readonly challenge: Challenge; readonly success: Success }

type SecondFactorResult<Confirmation> = {} extends Confirmation ? Confirmation | void : Confirmation

type StorageServices = Persistence.Persistence | RateLimiter.RateLimiter

/** @effect-expect-leaking HttpServerRequest */
const handlersKey = <Name extends string>(name: Name) =>
  Context.Service<MethodLayer<Name>, MethodHandlers>(`@repo/auth-kit/method/${name}`)

const isRateLimiterError = Schema.is(RateLimiter.RateLimiterError)

const isRateLimitExceeded = Schema.is(RateLimiter.RateLimitExceeded)

const tooManyTries = <A, E, R>(effect: Effect.Effect<A, E | RateLimiter.RateLimiterError, R>) =>
  Effect.catchIf(effect, isRateLimiterError, (error) =>
    isRateLimitExceeded(error.reason)
      ? Effect.fail(TooManyTriesError.make({ retryAfter: error.reason.retryAfter }))
      : Effect.die(error),
  )

/** The schema's own error would show the value, and so the code. */
const encodeOrDie = (schema: AnySchema, value: AnySchema["Type"]) =>
  Schema.encodeUnknownEffect(Schema.toCodecJson(schema))(value).pipe(
    Effect.catch(() => Effect.die(new Error("A login handler returned a value that its schema refuses"))),
  )

type NoFields = Schema.Struct<{}>

type StartOptions = {
  readonly payload?: AnyStruct
  readonly success?: AnySchema
  readonly error?: ReadonlyArray<AnyError>
}

type StartOf<O> = O extends StartOptions
  ? Start<
      O extends { readonly payload: infer P extends AnyStruct } ? P : NoFields,
      O extends { readonly success: infer S extends AnySchema } ? S : HttpApiSchema.NoContent,
      O extends { readonly error: ReadonlyArray<infer E extends AnyError> } ? E : never
    >
  : undefined

type RequiresFirstStart<SecondFactor> = SecondFactor extends true ? {} : { readonly start: StartOptions }

export function make<
  const Name extends string,
  P extends AnyStruct,
  C extends AnyStruct = NoFields,
  E extends AnyError = never,
  O extends OrNone<StartOptions> = undefined,
  const SecondFactor extends boolean = false,
>(
  name: Name,
  options: RequiresFirstStart<SecondFactor> & {
    readonly secondFactor?: SecondFactor
    readonly start?: O & { readonly [K in Exclude<keyof O, keyof StartOptions>]: never }
    readonly confirm: {
      readonly payload: P
      readonly confirmation?: C
      readonly error?: ReadonlyArray<E>
    }
  },
): AuthMethod<Name, SecondFactor, StartOf<O>, Confirm<P, C, E>>
export function make(
  name: string,
  {
    secondFactor = false,
    start,
    confirm,
  }: {
    readonly secondFactor?: boolean
    readonly start?: StartOptions
    readonly confirm: Partial<Confirm> & Pick<Confirm, "payload">
  },
): AnyMethod {
  return {
    name,
    secondFactor,
    start: start && { payload: Schema.Struct({}), success: HttpApiSchema.NoContent, error: [], ...start },
    confirm: { confirmation: Schema.Struct({}), error: [], ...confirm },
    handlers: handlersKey(name),
  }
}

type StartInput<S> = S extends Start ? [payload: S["payload"]["Type"]] : never

type StartOutput<S, Challenge> = S extends Start ? StartResult<Challenge, S["success"]["Type"]> : never

type StartError<S> = S extends Start ? HandlerError<S> : never

// Only says what is required: TypeScript does not type a handler's payload through a condition.
type RequiresStart<S> = S extends Start
  ? { readonly challenge: unknown; readonly start: unknown }
  : { readonly challenge?: never; readonly start?: never }

type ConfirmInput<S, C extends Confirm, Challenge> = S extends Start
  ? [payload: C["payload"]["Type"], challenge: Challenge]
  : [payload: C["payload"]["Type"]]

type ConfirmResult<SecondFactor, C extends Confirm> = SecondFactor extends true
  ? SecondFactorResult<C["confirmation"]["Type"]>
  : LoginIdentity & C["confirmation"]["Type"]

type Provided<SecondFactor> = SecondFactor extends true ? Request | CurrentLogin : Request

type LooseHandlers = {
  readonly challenge: AnySchema
  start(payload: AnyPayload): Effect.Effect<StartResult<unknown, unknown>, AnyError["Type"], Request>
  confirm(
    payload: AnyPayload,
    challenge?: AnySchema["Type"],
  ): Effect.Effect<LoginIdentity & object, AnyError["Type"], Request>
}

/** The signature of `layer` requires these. An absent `start` is never called. */
function looseHandlers(handlersOfApp: Pick<LooseHandlers, "confirm">): LooseHandlers
function looseHandlers(handlersOfApp: Pick<LooseHandlers, "confirm">) {
  return handlersOfApp
}

export function layer<
  Name extends string,
  SecondFactor extends boolean,
  S extends OrNone<Start>,
  C extends Confirm,
  Challenge = never,
  R1 = never,
  R2 = never,
>(
  method: AuthMethod<Name, SecondFactor, S, C>,
  handlers: RequiresStart<S> & {
    readonly challenge?: Schema.Codec<Challenge, unknown>
    readonly start?: (...input: StartInput<S>) => Effect.Effect<StartOutput<S, Challenge>, StartError<S>, R1>
    readonly confirm: (
      ...input: ConfirmInput<S, C, Challenge>
    ) => Effect.Effect<ConfirmResult<SecondFactor, C>, HandlerError<C>, R2>
  },
): Layer.Layer<MethodLayer<Name>, never, Exclude<R1 | R2, Provided<SecondFactor>> | StorageServices>
export function layer(
  { name, secondFactor, start, confirm, handlers }: AnyMethod,
  handlersOfApp: Pick<LooseHandlers, "confirm">,
): object {
  const app = looseHandlers(handlersOfApp)

  return Layer.effect(
    handlers,
    Effect.gen(function* () {
      const pendingLogins = yield* PendingLogins
      const run = yield* capture<Request, Request>()

      const provideLogin = <A, E>(handler: Effect.Effect<A, E, Request>) =>
        secondFactor ? Effect.provideServiceEffect(handler, CurrentLogin, pendingLogins.current) : handler

      const findChallenge = Effect.gen(function* () {
        const saved = yield* pendingLogins.findChallenge(name)
        const challenge = yield* decodeSaved(Schema.toCodecJson(app.challenge), saved)
        yield* pendingLogins.takeTryOfLogin(name, LOGIN_CONFIRMS)

        return challenge
      })

      const takeSecondFactorTry = Effect.gen(function* () {
        const login = yield* pendingLogins.current
        yield* pendingLogins.takeTryOfIdentity(name, login, SECOND_FACTOR_CONFIRMS)

        return login
      })

      return {
        start: Effect.fn(`${name}.start`)(function* (payload: AnyPayload) {
          yield* pendingLogins.takeStart
          const result = yield* app.start(payload).pipe(run, tooManyTries, provideLogin)
          const challenge = yield* encodeOrDie(app.challenge, result.challenge)
          yield* pendingLogins.saveChallenge(name, challenge)

          return result.success
        }),
        confirm: Effect.fn(`${name}.confirm`)(function* (payload: AnyPayload) {
          const earlier = secondFactor ? yield* takeSecondFactorTry : undefined
          const challenge = start === undefined ? undefined : yield* findChallenge
          const found = yield* app.confirm(payload, challenge).pipe(run, tooManyTries, provideLogin)

          if (start !== undefined) {
            yield* pendingLogins.claim(name)
          }

          const details = yield* encodeOrDie(confirm.confirmation, found ?? {})

          return yield* pendingLogins.addConfirmation(earlier ?? found, { method: name, details })
        }),
      }
    }),
  ).pipe(Layer.provide(PendingLoginsLayer))
}
