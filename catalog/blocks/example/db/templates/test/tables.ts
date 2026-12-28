import { defineRelations, sql } from "drizzle-orm"
import { integer, serial, text } from "drizzle-orm/pg-core"
import { check, foreignKey, index, pgTable, unique, uniqueIndex } from "../src/table.ts"

// Tables of the tests only: `test/migrations` makes them, in a transaction that never commits.

export const authorTable = pgTable(
  "author",
  { id: serial("id").primaryKey(), email: text("email").notNull() },
  (table) => [
    unique("author_email_key").on(table.email),
    check("author_email_at", sql`${table.email} like '%@%'`),
  ],
)

export const postTable = pgTable(
  "post",
  { id: serial("id").primaryKey(), slug: text("slug").notNull(), authorId: integer("author_id").notNull() },
  (table) => [
    uniqueIndex("post_slug_key").on(table.slug),
    index("post_author_index").on(table.authorId),
    foreignKey({ name: "post_author_fkey", columns: [table.authorId], foreignColumns: [authorTable.id] }),
  ],
)

export const relations = defineRelations({ author: authorTable, post: postTable })
