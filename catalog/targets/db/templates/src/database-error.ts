import { EffectDrizzleQueryError } from "drizzle-orm/effect-core/errors"
import { Cause, Effect, Option, Predicate, Record, Schema, type Types } from "effect"
import {
  type ConstraintError,
  isSqlError,
  isSqlErrorReason,
  type SqlError,
  type SqlErrorReason,
  type UniqueViolation,
} from "effect/sql/SqlError"
import type { Constraint } from "./table.ts"

export class ForeignKeyViolation extends Schema.TaggedError<
  ForeignKeyViolation,
  { readonly brand: unique symbol }
>()("ForeignKeyViolation", { constraint: Schema.String, cause: Schema.Defect() }) {
  override get message() {
    return `violates foreign key ${this.constraint}`
  }
}

export class CheckViolation extends Schema.TaggedError<CheckViolation, { readonly brand: unique symbol }>()(
  "CheckViolation",
  { constraint: Schema.String, cause: Schema.Defect() },
) {
  override get message() {
    return `violates check ${this.constraint}`
  }
}

export class NotNullViolation extends Schema.TaggedError<
  NotNullViolation,
  { readonly brand: unique symbol }
>()("NotNullViolation", { column: Schema.String, cause: Schema.Defect() }) {
  override get message() {
    return `${this.column} must not be null`
  }
}

type ConstraintViolation = UniqueViolation | ForeignKeyViolation | CheckViolation

/** The violation of one constraint, such as a `UniqueViolation` of `"user_email_key"`. */
type ViolationOf<C extends Constraint> = C extends {
  readonly violation: infer Tag
  readonly name: infer Name
}
  ? Types.ExtractTag<ConstraintViolation, Tag & string> & { readonly constraint: Name }
  : never

/** Effect's own SQL errors, with its catch-all `ConstraintError` split by kind, and the constraints `C` by name. */
export type DatabaseError<C extends Constraint = Constraint> =
  | Exclude<SqlErrorReason, UniqueViolation>
  | NotNullViolation
  | ViolationOf<C>

const PostgresError = Schema.Struct({
  code: Schema.String,
  constraint: Schema.optionalKey(Schema.String),
  column: Schema.optionalKey(Schema.String),
})

const violationFromConstraintError = (reason: ConstraintError): DatabaseError =>
  Option.match(Schema.decodeUnknownOption(PostgresError)(reason.cause), {
    onNone: () => reason,
    onSome: ({ code, constraint = "unknown", column = "unknown" }) => {
      switch (code) {
        case "23502":
          return NotNullViolation.make({ column, cause: reason })
        case "23001": // ON DELETE RESTRICT
        case "23503":
          return ForeignKeyViolation.make({ constraint, cause: reason })
        case "23514":
          return CheckViolation.make({ constraint, cause: reason })
        default:
          return reason
      }
    },
  })

const databaseErrorFromReason = (reason: SqlErrorReason): DatabaseError =>
  Predicate.isTagged(reason, "ConstraintError") ? violationFromConstraintError(reason) : reason

type QueryFailure = EffectDrizzleQueryError | SqlError

const isDrizzleError = Schema.is(EffectDrizzleQueryError)

const isQueryFailure = <E>(error: E): error is Extract<E, QueryFailure> =>
  isSqlError(error) || isDrizzleError(error)

const sqlErrorFrom = (error: QueryFailure) =>
  isDrizzleError(error) && Cause.isCause(error.cause) ? Cause.squash(error.cause) : error

/** Replaces Drizzle's single query error with one tagged error per failure. Other errors pass through. */
export const withDatabaseErrors = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.catchIf(effect, isQueryFailure<E>, (error) => {
    const source = sqlErrorFrom(error)

    // A query that failed without a SQL error is a bug, not something to recover from.
    return isSqlError(source) ? source.reason.pipe(databaseErrorFromReason, Effect.fail) : Effect.die(error)
  })

const isOwnViolation = Schema.is(Schema.Union([ForeignKeyViolation, CheckViolation, NotNullViolation]))

const isDatabaseError = <E>(error: E): error is Extract<E, DatabaseError> =>
  isSqlErrorReason(error) || isOwnViolation(error)

type ConstraintName<E> = Extract<E, ConstraintViolation>["constraint"]

type Handler = () => Effect.Effect<unknown, unknown, unknown>

type Handled<Handlers> = {
  [Name in keyof Handlers]: ReturnType<Extract<Handlers[Name], Handler>>
}[keyof Handlers]

/**
 * Turns violations of the named constraints into errors of your own, and dies on every other database error.
 * Only constraints the effect can violate are accepted.
 */
export function catchConstraints<E, Handlers extends { readonly [Name in ConstraintName<E>]?: Handler }>(
  handlers: Handlers & { readonly [Name in Exclude<keyof Handlers, ConstraintName<E>>]: never },
): <A, R>(
  effect: Effect.Effect<A, E, R>,
) => Effect.Effect<
  A | Effect.Success<Handled<Handlers>>,
  Exclude<E, DatabaseError> | Effect.Error<Handled<Handlers>>,
  R | Effect.Services<Handled<Handlers>>
>
export function catchConstraints(handlers: Record.ReadonlyRecord<string, () => Effect.Effect<never>>) {
  return <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.catchIf(effect, isDatabaseError<E>, (error) =>
      Option.match(
        Predicate.hasProperty(error, "constraint") ? Record.get(handlers, error.constraint) : Option.none(),
        {
          onNone: () => Effect.die(error),
          onSome: (handle) => handle(),
        },
      ),
    )
}
