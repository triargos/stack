import { text, timestamp } from "drizzle-orm/pg-core"
import { pgTable } from "./table.ts"

export const noteTable = pgTable("note", {
  id: text("id").primaryKey(),
  text: text("text").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
})
