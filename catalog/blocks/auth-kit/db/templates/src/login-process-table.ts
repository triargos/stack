import { jsonb, text, timestamp } from "drizzle-orm/pg-core"
import { index, pgTable } from "./table.ts"

export const loginProcessTable = pgTable(
  "login_process",
  {
    id: text("id").primaryKey(),
    method: text("method").notNull(),
    encryptedChallenge: text("encrypted_challenge").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }).notNull(),
    /** AuthKit's `LoginStep`s, encoded. */
    steps: jsonb("steps").notNull(),
  },
  (table) => [index("login_process_started_at_index").on(table.startedAt)],
)
