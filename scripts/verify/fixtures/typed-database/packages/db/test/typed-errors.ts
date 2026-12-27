import type { AnyPgColumn } from "drizzle-orm/pg-core"
import * as Pg from "drizzle-orm/pg-core"
import { Effect, type Types } from "effect"
import { authorTable } from "../src/author-table.ts"
import { Db, requireTransaction, type Transaction } from "../src/db.ts"
import { postTable } from "../src/post-table.ts"
import { type ConstraintsOnto, foreignKey, type ForeignKeysOnto, pgTable } from "../src/table.ts"

// Checked by `pnpm typecheck`, never run.

type NamesOf<Query> =
  Query extends Effect.Effect<unknown, infer E, unknown>
    ? E extends { readonly constraint: infer Name }
      ? Name
      : never
    : never

type Holds<Statement extends true> = Statement

const makeQueries = Effect.gen(function* () {
  const db = yield* Db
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
})

type Queries = Effect.Success<typeof makeQueries>

type OfPost = "post_pkey" | "post_slug_key" | "post_author_fkey"

type OfAuthor = "author_pkey" | "author_email_key" | "author_email_at"

export type QueryChecks = [
  Holds<Types.Equals<NamesOf<Queries["insert"]>, OfPost>>,
  Holds<Types.Equals<NamesOf<Queries["upsert"]>, OfPost>>,
  Holds<Types.Equals<NamesOf<Queries["updateAuthor"]>, OfAuthor | "post_author_fkey">>,
  Holds<Types.Equals<NamesOf<Queries["deleteAuthor"]>, "post_author_fkey">>,
  Holds<Types.Equals<NamesOf<Queries["deletePost"]>, never>>,
  Holds<Types.Equals<NamesOf<Queries["select"]>, never>>,
  Holds<Types.Equals<Effect.Services<Queries["lock"]>, Transaction>>,
  Holds<Types.Equals<Effect.Services<Queries["locked"]>, never>>,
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

const cascading = { organization, team, member, log }

type Stops<Action extends "onDelete" | "onUpdate", Table> = ConstraintsOnto<
  ForeignKeysOnto<typeof cascading>,
  Action,
  Table
>["name"]

export type CascadeChecks = [
  Holds<Types.Equals<Stops<"onDelete", "organization">, "member_team">>,
  Holds<Types.Equals<Stops<"onDelete", "member">, "member_lead">>,
  Holds<Types.Equals<Stops<"onUpdate", "organization">, "team_organization" | "log_organization">>,
]
