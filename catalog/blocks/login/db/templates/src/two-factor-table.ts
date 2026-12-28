import { integer, text, timestamp } from "drizzle-orm/pg-core"
import { foreignKey, pgTable } from "./table.ts"
import { userTable } from "./user-table.ts"

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" })

export const twoFactorTable = pgTable(
  "two_factor",
  {
    userId: text("user_id").primaryKey(),
    encryptedSecret: text("encrypted_secret").notNull(),
    /** Null until the setup is finished. */
    enabledAt: instant("enabled_at"),
    /** The time step of the last accepted code: that one and older ones are refused. */
    lastTimeStep: integer("last_time_step").notNull().default(0),
    recoveryCodeHashes: text("recovery_code_hashes").array().notNull().default([]),
    triesLeft: integer("tries_left").notNull(),
    lastTryAt: instant("last_try_at"),
  },
  (table) => [
    foreignKey({
      name: "two_factor_user_id_fkey",
      columns: [table.userId],
      foreignColumns: [userTable.id],
      onDelete: "cascade",
    }),
  ],
)
