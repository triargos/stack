import { sql } from "drizzle-orm"
import { bigint, text } from "drizzle-orm/pg-core"
import { index, pgTable, primaryKey } from "./table.ts"

/** Effect's `Persistence.layerSql` makes it when it is missing, which fails if several servers do so at once. */
export const effectPersistenceTable = pgTable(
  "effect_persistence",
  {
    storeId: text("store_id").notNull(),
    id: text("id").notNull(),
    value: text("value").notNull(),
    expires: bigint("expires", { mode: "number" }),
  },
  (table) => [
    primaryKey({ name: "effect_persistence_pkey", columns: [table.storeId, table.id] }),
    index("effect_persistence_expires_idx")
      .on(table.expires)
      .where(sql`expires is not null`),
  ],
)
