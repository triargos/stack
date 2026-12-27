import { getColumns, type SQL } from "drizzle-orm"
import * as Pg from "drizzle-orm/pg-core"
import { Array, Predicate, Record } from "effect"

type Violation = "UniqueViolation" | "ForeignKeyViolation" | "CheckViolation"

export interface Constraint<Tag extends Violation = Violation, Name extends string = string> {
  readonly violation: Tag
  readonly name: Name
}

interface ForeignKey<
  Name extends string = string,
  Target extends string = string,
  OnDelete extends Pg.UpdateDeleteAction = Pg.UpdateDeleteAction,
  OnUpdate extends Pg.UpdateDeleteAction = Pg.UpdateDeleteAction,
> extends Constraint<"ForeignKeyViolation", Name> {
  readonly references: Target
  readonly onDelete: OnDelete
  readonly onUpdate: OnUpdate
}

declare const constraint: unique symbol

/**
 * Drizzle's types forget which constraints a table has. The functions below are Drizzle's own, each with one overload
 * that adds them. `constraint` exists only in types.
 */
export interface Constrained<C extends Constraint> {
  readonly [constraint]: C
}

// Postgres cuts longer names, after which the name in an error no longer matches the one in the types.
const maxNameBytes = 63

const validConstraintName = (name: string) => {
  if (new TextEncoder().encode(name).length > maxNameBytes) {
    throw new Error(`"${name}" is longer than the ${maxNameBytes} bytes Postgres keeps`)
  }

  return name
}

type IndexOn<C extends Constraint> = {
  readonly on: (...columns: Parameters<Pg.IndexBuilderOn["on"]>) => Pg.IndexBuilder & Constrained<C>
  readonly using: (...columns: Parameters<Pg.IndexBuilderOn["using"]>) => Pg.IndexBuilder & Constrained<C>
}

export function index(name: string): IndexOn<never>
export function index(name: string): Pick<Pg.IndexBuilderOn, "on" | "using"> {
  return Pg.index(name)
}

export function uniqueIndex<const Name extends string>(
  name: Name,
): IndexOn<Constraint<"UniqueViolation", Name>>
export function uniqueIndex(name: string): Pick<Pg.IndexBuilderOn, "on" | "using"> {
  return Pg.uniqueIndex(validConstraintName(name))
}

export function unique<const Name extends string>(
  name: Name,
): {
  readonly on: (
    ...columns: [Pg.PgColumn, ...Pg.PgColumn[]]
  ) => Pg.UniqueConstraintBuilder & Constrained<Constraint<"UniqueViolation", Name>>
}
export function unique(name: string): Pg.UniqueOnConstraintBuilder {
  return Pg.unique(validConstraintName(name))
}

export function primaryKey<const Name extends string>(config: {
  readonly name: Name
  readonly columns: ColumnList
}): Pg.PrimaryKeyBuilder & Constrained<Constraint<"UniqueViolation", Name>>
export function primaryKey(config: {
  readonly name: string
  readonly columns: ColumnList
}): Pg.PrimaryKeyBuilder {
  return Pg.primaryKey({ columns: config.columns, name: validConstraintName(config.name) })
}

export function check<const Name extends string>(
  name: Name,
  condition: SQL,
): Pg.CheckBuilder & Constrained<Constraint<"CheckViolation", Name>>
export function check(name: string, condition: SQL): Pg.CheckBuilder {
  return Pg.check(validConstraintName(name), condition)
}

type MatchingColumns<Columns> = { readonly [Key in keyof Columns]: Pg.AnyPgColumn }

type TargetTableName<TargetColumns> = TargetColumns extends readonly Pg.AnyPgColumn[]
  ? TargetColumns[number]["_"]["tableName"]
  : never

type RequireTargetTableName<TargetColumns> =
  string extends TargetTableName<TargetColumns> ? "name the table in the type of its column" : unknown

type ColumnList = [Pg.AnyPgColumn, ...Pg.AnyPgColumn[]]

/**
 * The actions are options here, not methods, so that the type knows them. When two tables point at each other, write
 * one side as `foreignColumns: (): [AnyPgColumn<{ tableName: "other" }>] => [other.id]`.
 */
export function foreignKey<
  const Name extends string,
  Columns extends ColumnList,
  TargetColumns extends MatchingColumns<Columns>,
  OnDelete extends Pg.UpdateDeleteAction = "no action",
  OnUpdate extends Pg.UpdateDeleteAction = "no action",
>(config: {
  readonly name: Name
  readonly columns: Columns
  readonly foreignColumns: (TargetColumns | (() => TargetColumns)) & RequireTargetTableName<TargetColumns>
  readonly onDelete?: OnDelete
  readonly onUpdate?: OnUpdate
}): Constrained<ForeignKey<Name, TargetTableName<TargetColumns>, OnDelete, OnUpdate>>
export function foreignKey(config: {
  readonly name: string
  readonly columns: ColumnList
  readonly foreignColumns: ColumnList | (() => ColumnList)
  readonly onDelete?: Pg.UpdateDeleteAction
  readonly onUpdate?: Pg.UpdateDeleteAction
}): object {
  const { name, columns, foreignColumns, onDelete = "no action", onUpdate = "no action" } = config

  return Pg.foreignKey({
    name: validConstraintName(name),
    columns,
    foreignColumns: Predicate.isFunction(foreignColumns) ? foreignColumns() : foreignColumns,
  })
    .onDelete(onDelete)
    .onUpdate(onUpdate)
}

/** Unlike Drizzle's, these columns know their table, which a foreign key to the table itself needs. */
type TableColumns<Table extends string, Columns> = {
  [Key in keyof Columns]: Pg.ExtraConfigColumn<Pg.PgColumnBaseConfig & { tableName: Table }>
}

type InlinePrimaryKey<Columns, Table extends string> = true extends {
  [Key in keyof Columns]: Columns[Key] extends { readonly _: { readonly isPrimaryKey: true } } ? true : false
}[keyof Columns]
  ? Constraint<"UniqueViolation", `${Table}_pkey`>
  : never

const InlineForeignKeys = Symbol.for("drizzle:PgInlineForeignKeys")

const hasInlineConstraint = (table: Pg.PgTable) =>
  Array.some(Record.values(getColumns(table)), (column) => column.isUnique) ||
  (Predicate.hasProperty(table, InlineForeignKeys) &&
    Array.isArray(table[InlineForeignKeys]) &&
    Array.isArrayNonEmpty(table[InlineForeignKeys]))

/**
 * Drizzle's `pgTable`, with the constraints of the table in its type. It refuses constraints whose names the type
 * cannot see: Drizzle's own builders do not compile, and an inline `.unique()` or `.references()` throws.
 */
export function pgTable<
  Table extends string,
  Columns extends Record<string, Pg.AnyPgColumnBuilder>,
  Extra extends Constrained<Constraint> | Pg.PgPolicy = never,
>(
  name: Table,
  columns: Columns,
  extra?: (table: TableColumns<Table, Columns>) => Extra[],
): Pg.PgTableWithColumns<{
  name: Table
  schema: undefined
  columns: Pg.PgBuildColumns<Table, Columns>
  dialect: "pg"
  isAlias: false
}> &
  Constrained<(Extra extends Constrained<infer C> ? C : never) | InlinePrimaryKey<Columns, Table>>
export function pgTable(
  name: string,
  columns: Record<string, Pg.AnyPgColumnBuilder>,
  extra?: (table: Pg.PgBuildExtraConfigColumns<typeof columns>) => Pg.PgTableExtraConfigValue[],
): object {
  validConstraintName(`${name}_pkey`)
  const table = Pg.pgTable(name, columns, extra)

  if (hasInlineConstraint(table)) {
    throw new Error(`"${name}" has an inline .unique() or .references(): name it below the columns`)
  }

  return table
}

export type TableConstraints<Table> = Table extends Constrained<infer C> ? C : never

export type SchemaConstraints<Tables> = { [Key in keyof Tables]: TableConstraints<Tables[Key]> }[keyof Tables]

/** The foreign keys of these tables by the table they point at. Built once, so that following them stays cheap. */
export type ForeignKeysByTarget<Tables> = {
  [Entry in TableForeignKeys<Tables> as Entry["foreignKey"]["references"]]: Entry
}

type TableForeignKeys<Tables> = {
  [Key in keyof Tables]: Tables[Key] extends Pg.PgTable & Constrained<infer C>
    ? C extends ForeignKey
      ? { readonly foreignKey: C; readonly table: Tables[Key]["_"]["name"] }
      : never
    : never
}[keyof Tables]

/**
 * The foreign keys that stop a row of these tables from being deleted, or its key from being changed. A key that
 * cascades does not stop it, but the tables it cascades into may.
 */
export type BlockingForeignKeys<
  ForeignKeys,
  Action extends "onDelete" | "onUpdate",
  TableNames,
  Visited = never,
  Found extends ForeignKey = never,
> = [TableNames] extends [never]
  ? Found
  : ForeignKeys[TableNames & keyof ForeignKeys] extends infer Entry
    ? BlockingForeignKeys<
        ForeignKeys,
        Action,
        Exclude<CascadedTable<Entry, Action>, Visited | TableNames>,
        Visited | TableNames,
        Found | RestrictingKey<Entry, Action>
      >
    : never

type CascadedTable<Entry, Action extends "onDelete" | "onUpdate"> = Entry extends {
  readonly foreignKey: { readonly [_ in Action]: "cascade" }
  readonly table: infer Table
}
  ? Table
  : never

type RestrictingKey<Entry, Action extends "onDelete" | "onUpdate"> = Entry extends {
  readonly foreignKey: infer Key extends ForeignKey
}
  ? Key[Action] extends "cascade" | "set null"
    ? never
    : Key
  : never
