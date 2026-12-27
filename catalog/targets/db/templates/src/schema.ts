import { defineRelations } from "drizzle-orm"

/**
 * Every table of the database. `Db` takes from here which foreign keys can stop a delete, and which tables
 * `db.query` can read.
 */
export const relations = defineRelations({})
