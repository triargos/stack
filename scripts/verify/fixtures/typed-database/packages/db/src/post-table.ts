import { integer, serial, text } from "drizzle-orm/pg-core"
import { authorTable } from "./author-table.ts"
import { foreignKey, index, pgTable, uniqueIndex } from "./table.ts"

export const postTable = pgTable(
  "post",
  { id: serial("id").primaryKey(), slug: text("slug").notNull(), authorId: integer("author_id").notNull() },
  (table) => [
    uniqueIndex("post_slug_key").on(table.slug),
    index("post_author_index").on(table.authorId),
    foreignKey({ name: "post_author_fkey", columns: [table.authorId], foreignColumns: [authorTable.id] }),
  ],
)
