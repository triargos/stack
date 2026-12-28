import { integer, text, timestamp } from "drizzle-orm/pg-core"
import { index, pgTable } from "./table.ts"

export const loginAttemptTable = pgTable(
  "login_attempt",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    encryptedCode: text("encrypted_code").notNull(),
    triesLeft: integer("tries_left").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [
    index("login_attempt_email_index").on(table.email),
    index("login_attempt_expires_at_index").on(table.expiresAt),
  ],
)
