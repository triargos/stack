import { integer, text, timestamp } from "drizzle-orm/pg-core"
import { index, pgTable } from "./table.ts"

export const rateLimitTable = pgTable(
  "rate_limit",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [index("rate_limit_expires_at_index").on(table.expiresAt)],
)
