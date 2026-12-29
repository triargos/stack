import { boolean, text, timestamp } from "drizzle-orm/pg-core"
import { pgTable, unique } from "./table.ts"

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" }).notNull()

/** Better Auth reads it too, by these names of the columns. */
export const userTable = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    emailVerified: boolean("emailVerified").notNull(),
    name: text("name").notNull(),
    image: text("image"),
    createdAt: instant("createdAt"),
    updatedAt: instant("updatedAt"),
  },
  (table) => [unique("user_email_key").on(table.email)],
)
