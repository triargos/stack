import { serial, text } from "drizzle-orm/pg-core"
import { check, pgTable, unique } from "./table.ts"
import { sql } from "drizzle-orm"

export const authorTable = pgTable(
  "author",
  { id: serial("id").primaryKey(), email: text("email").notNull() },
  (table) => [
    unique("author_email_key").on(table.email),
    check("author_email_at", sql`${table.email} like '%@%'`),
  ],
)
