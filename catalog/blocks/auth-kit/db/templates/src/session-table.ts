import { json, text, timestamp } from "drizzle-orm/pg-core"
import { foreignKey, index, pgTable, unique } from "./table.ts"
import { userTable } from "./user-table.ts"

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" }).notNull()

/** Better Auth's table, by its names of the columns. */
export const sessionTable = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull(),
    userId: text("userId").notNull(),
    ipAddress: text("ipAddress"),
    userAgent: text("userAgent"),
    /** AuthKit's `Login`, encoded: which methods confirmed it, and when. */
    login: json("login").notNull(),
    expiresAt: instant("expiresAt"),
    createdAt: instant("createdAt"),
    updatedAt: instant("updatedAt"),
  },
  (table) => [
    unique("session_token_key").on(table.token),
    index("session_user_id_index").on(table.userId),
    index("session_expires_at_index").on(table.expiresAt),
    foreignKey({
      name: "session_user_id_fkey",
      columns: [table.userId],
      foreignColumns: [userTable.id],
      onDelete: "cascade",
    }),
  ],
)
