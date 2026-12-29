import { boolean, doublePrecision, text, timestamp } from "drizzle-orm/pg-core"
import { index, pgTable } from "./table.ts"

export const rateLimitTable = pgTable(
  "rate_limit",
  {
    key: text("key").primaryKey(),
    /** Taken in the window that ends at `expiresAt`. */
    tokens: doublePrecision("tokens").notNull(),
    /** Whether the last take was let through: `returning` sees only the new row, so the row has to say. */
    admitted: boolean("admitted").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [index("rate_limit_expires_at_index").on(table.expiresAt)],
)
