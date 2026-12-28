import type { AnyPgColumn } from "drizzle-orm/pg-core"
import * as Pg from "drizzle-orm/pg-core"
import { Effect, type Types } from "effect"
import { catchConstraints } from "../src/database-error.ts"
import { requireTransaction, type Transaction, type TypedDatabase } from "../src/db.ts"
import { type BlockingForeignKeys, foreignKey, type ForeignKeysByTarget, pgTable } from "../src/table.ts"
import { authorTable, postTable, type relations } from "./tables.ts"

// Checked by `pnpm typecheck`, never run.

type ConstraintNames<Query> =
  Query extends Effect.Effect<unknown, infer E, unknown>
    ? E extends { readonly constraint: infer Name }
      ? Name
      : never
    : never

type Assert<Statement extends true> = Statement

const makeQueries = (db: TypedDatabase<typeof relations>) => {
  const insert = db.insert(postTable).values({ slug: "a", authorId: 1 })
  const lock = db.select().from(postTable).for("update").pipe(requireTransaction)

  return {
    insert,
    upsert: insert.onConflictDoUpdate({ target: postTable.slug, set: { authorId: 2 } }).returning(),
    updateAuthor: db.update(authorTable).set({ email: "a" }),
    deleteAuthor: db.delete(authorTable),
    deletePost: db.delete(postTable),
    select: db.select().from(postTable),
    lock,
    locked: lock.pipe(db.transaction),
    // @ts-expect-error -- Drizzle's own table does not say which constraints it has
    plain: db.delete(Pg.pgTable("plain", { id: Pg.integer("id") })),
  }
}

type Queries = ReturnType<typeof makeQueries>

type Handle = (insert: Queries["insert"]) => void

// @ts-expect-error -- the constraint is post_slug_key
export const misspelled: Handle = catchConstraints({ post_slgu_key: () => Effect.void })

type PostConstraint = "post_pkey" | "post_slug_key" | "post_author_fkey"

type AuthorConstraint = "author_pkey" | "author_email_key" | "author_email_at"

export type QueryChecks = [
  Assert<Types.Equals<ConstraintNames<Queries["insert"]>, PostConstraint>>,
  Assert<Types.Equals<ConstraintNames<Queries["upsert"]>, PostConstraint>>,
  Assert<Types.Equals<ConstraintNames<Queries["updateAuthor"]>, AuthorConstraint | "post_author_fkey">>,
  Assert<Types.Equals<ConstraintNames<Queries["deleteAuthor"]>, "post_author_fkey">>,
  Assert<Types.Equals<ConstraintNames<Queries["deletePost"]>, never>>,
  Assert<Types.Equals<ConstraintNames<Queries["select"]>, never>>,
  Assert<Types.Equals<Effect.Services<Queries["lock"]>, Transaction>>,
  Assert<Types.Equals<Effect.Services<Queries["locked"]>, never>>,
]

// @ts-expect-error -- Drizzle's own builder loses the name
export const forgotten = pgTable("forgotten", { id: Pg.integer("id") }, (table) => [
  Pg.unique("a").on(table.id),
])

// organization <-cascade- team <-restrict- member, organization <-set null- log, and team -cascade-> organization
const organization = pgTable(
  "organization",
  { id: Pg.serial("id").primaryKey(), teamId: Pg.integer("team_id") },
  (table) => [
    foreignKey({
      name: "organization_team",
      columns: [table.teamId],
      foreignColumns: (): [AnyPgColumn<{ tableName: "team" }>] => [team.id],
      onDelete: "cascade",
    }),
  ],
)

const team = pgTable(
  "team",
  { id: Pg.serial("id").primaryKey(), organizationId: Pg.integer("organization_id") },
  (table) => [
    foreignKey({
      name: "team_organization",
      columns: [table.organizationId],
      foreignColumns: [organization.id],
      onDelete: "cascade",
    }),
  ],
)

const member = pgTable(
  "member",
  { id: Pg.serial("id").primaryKey(), teamId: Pg.integer("team_id"), leadId: Pg.integer("lead_id") },
  (table) => [
    foreignKey({
      name: "member_team",
      columns: [table.teamId],
      foreignColumns: [team.id],
      onDelete: "restrict",
    }),
    foreignKey({ name: "member_lead", columns: [table.leadId], foreignColumns: [table.id] }),
  ],
)

const log = pgTable("log", { organizationId: Pg.integer("organization_id") }, (table) => [
  foreignKey({
    name: "log_organization",
    columns: [table.organizationId],
    foreignColumns: [organization.id],
    onDelete: "set null",
  }),
])

const tables = { organization, team, member, log }

type BlockingNames<Action extends "onDelete" | "onUpdate", Table> = BlockingForeignKeys<
  ForeignKeysByTarget<typeof tables>,
  Action,
  Table
>["name"]

export type CascadeChecks = [
  Assert<Types.Equals<BlockingNames<"onDelete", "organization">, "member_team">>,
  Assert<Types.Equals<BlockingNames<"onDelete", "member">, "member_lead">>,
  Assert<Types.Equals<BlockingNames<"onUpdate", "organization">, "team_organization" | "log_organization">>,
]
