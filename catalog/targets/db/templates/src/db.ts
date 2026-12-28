import { PgClient } from "@effect/sql-pg"
import type { QueryEffectHKTBase } from "drizzle-orm/effect-core"
import * as PgDrizzle from "drizzle-orm/effect-postgres"
import type { EffectPgQueryResultHKT } from "drizzle-orm/effect-postgres/session"
import type { PgInsertColumns } from "drizzle-orm/pg-core/db"
import type { PgEffectDatabase } from "drizzle-orm/pg-core/effect/db"
import type { PgEffectDeleteBase } from "drizzle-orm/pg-core/effect/delete"
import type { PgEffectInsertHKT } from "drizzle-orm/pg-core/effect/insert"
import type { PgEffectUpdateHKT } from "drizzle-orm/pg-core/effect/update"
import type { PgInsertBuilder } from "drizzle-orm/pg-core/query-builders/insert"
import type { PgUpdateBuilder } from "drizzle-orm/pg-core/query-builders/update"
import type { PgTable } from "drizzle-orm/pg-core/table"
import type { AnyRelations } from "drizzle-orm/relations"
import type { InferInsertModel, RequiredInsertKeys } from "drizzle-orm/table"
import { Config, Context, Effect, Layer } from "effect"
import { type DatabaseError, withDatabaseErrors } from "./database-error.ts"
import { relations } from "./schema.ts"
import type {
  BlockingForeignKeys,
  Constrained,
  Constraint,
  ForeignKeysByTarget,
  SchemaConstraints,
  TableConstraints,
} from "./table.ts"

type ConstrainedTable = PgTable & Constrained<Constraint>

interface QueryEffect<C extends Constraint> extends QueryEffectHKTBase {
  readonly error: DatabaseError<C>
  readonly context: never
}

type DrizzleDatabase<C extends Constraint, Relations extends AnyRelations> = PgEffectDatabase<
  QueryEffect<C>,
  EffectPgQueryResultHKT,
  Relations
>

type RelationTables<Relations extends AnyRelations> = { [Key in keyof Relations]: Relations[Key]["table"] }

/**
 * Drizzle's database, failing with a `DatabaseError` that names the constraints a query can violate.
 * Raw SQL, and a `with` that may contain writes, can violate any in the schema.
 */
export interface TypedDatabase<
  Relations extends AnyRelations,
  AnyConstraint extends Constraint = SchemaConstraints<RelationTables<Relations>>,
  ForeignKeys = ForeignKeysByTarget<RelationTables<Relations>>,
>
  extends
    Omit<
      DrizzleDatabase<never, Relations>,
      "insert" | "update" | "delete" | "transaction" | "with" | "execute" | "call"
    >,
    Pick<DrizzleDatabase<AnyConstraint, Relations>, "with" | "execute" | "call"> {
  readonly insert: <
    Table extends ConstrainedTable,
    Columns extends (keyof InferInsertModel<Table, { override: true }>)[] = [],
    Required extends string = RequiredInsertKeys<Table>,
  >(
    table: Table,
    ...columns: PgInsertColumns<Columns, Required>
  ) => PgInsertBuilder<
    Table,
    EffectPgQueryResultHKT,
    Columns extends [] ? "all" : Columns,
    false,
    PgEffectInsertHKT<QueryEffect<TableConstraints<Table>>>
  >
  readonly update: <Table extends ConstrainedTable>(
    table: Table,
  ) => PgUpdateBuilder<
    Table,
    EffectPgQueryResultHKT,
    PgEffectUpdateHKT<
      QueryEffect<TableConstraints<Table> | BlockingForeignKeys<ForeignKeys, "onUpdate", Table["_"]["name"]>>
    >
  >
  readonly delete: <Table extends ConstrainedTable>(
    table: Table,
  ) => PgEffectDeleteBase<
    Table,
    EffectPgQueryResultHKT,
    undefined,
    undefined,
    false,
    never,
    QueryEffect<BlockingForeignKeys<ForeignKeys, "onDelete", Table["_"]["name"]>>
  >
  /**
   * Runs an effect in a transaction, or in a savepoint when one is already open: `effect.pipe(db.transaction)`.
   * Every query the effect runs joins it, however deep in the call stack.
   */
  readonly transaction: <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | DatabaseError<never>, Exclude<R, Transaction>>
  /** Runs an effect once the open transaction commits, never if it rolls back, and at once outside of one. */
  readonly afterCommit: PgClient.PgClient["afterCommit"]
}

export class Transaction extends Context.Service<Transaction, true>()("@repo/db/db/Transaction") {}

/** For work that is only correct inside a transaction, such as `select … for update`: elsewhere it does not compile. */
export const requireTransaction = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R | Transaction> => Effect.andThen(Transaction, effect)

/** Drizzle's types cannot say which error a query has, so the overload does. */
function makeTypedDatabase<Relations extends AnyRelations>(
  db: PgDrizzle.EffectPgDatabase<Relations>,
  client: PgClient.PgClient,
): TypedDatabase<Relations>
function makeTypedDatabase(db: PgDrizzle.EffectPgDatabase, client: PgClient.PgClient): object {
  return Object.assign(db, {
    transaction: <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      effect.pipe(Effect.provideService(Transaction, true), client.withTransaction, withDatabaseErrors),
    afterCommit: client.afterCommit,
  })
}

const make = Effect.gen(function* () {
  const client = yield* PgClient.PgClient
  const db = yield* PgDrizzle.makeWithDefaults({ relations })

  // Every query, in or out of a transaction, is prepared by the session. So that is the one place to do this.
  const { session } = db._
  const prepareQuery = session.prepareQuery.bind(session)
  session.prepareQuery = (...args) => {
    const prepared = prepareQuery(...args)
    const execute = prepared.execute.bind(prepared)

    return Object.assign(prepared, {
      execute: (values?: Parameters<typeof execute>[0]) => withDatabaseErrors(execute(values)),
    })
  }

  return makeTypedDatabase(db, client)
})

const PgClientLayer = PgClient.layerConfig({
  url: Config.Redacted("DATABASE_URL"),
  applicationName: Config.succeed("{{stack:projectName}}"),
})

export class Db extends Context.Service<Db>()("@repo/db/db", { make }) {}

export const DbLayer = Layer.effect(Db, Db.make).pipe(Layer.provideMerge(PgClientLayer))
