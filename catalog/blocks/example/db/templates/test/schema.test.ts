import { assert, layer } from "@effect/vitest"
import { sql } from "drizzle-orm"
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core"
import { Array, Effect, Order, Record } from "effect"
import { Db, DbLayer } from "../src/db.ts"
import { relations } from "../src/schema.ts"

const actionCodes = { "no action": "a", restrict: "r", cascade: "c", "set null": "n", "set default": "d" }

const constraintsOf = (table: PgTable) => {
  const { name, columns, primaryKeys, uniqueConstraints, indexes, checks, foreignKeys } =
    getTableConfig(table)

  const inlinePrimaryKeys = Array.filter(columns, (column) => column.primary)
  const uniqueIndexes = Array.filter(indexes, (index) => index.config.unique)

  const names = [
    Array.map(inlinePrimaryKeys, () => `${name}_pkey`),
    Array.map([...primaryKeys, ...uniqueConstraints], (key) => key.getName()),
    Array.map(uniqueIndexes, (index) => index.config.name),
    Array.map(checks, (check) => check.name),
    Array.map(foreignKeys, (key) => {
      const onDelete = actionCodes[key.onDelete ?? "no action"]
      const onUpdate = actionCodes[key.onUpdate ?? "no action"]

      return `${key.getName()} ${onDelete}${onUpdate}`
    }),
  ]

  return Array.map(Array.flatten(names), (constraint) => `${name}: ${constraint}`)
}

// `Db` names constraints from the tables in `schema.ts`. A table missing there, or a constraint that only the
// database has, would make those names wrong.
layer(DbLayer)("schema.ts", (it) => {
  it.effect("declares the same constraints as the migrated database", () =>
    Effect.gen(function* () {
      const db = yield* Db

      const actual = yield* db.execute<{ name: string }>(
        sql`
          select pg_class.relname || ': ' || conname
            || case contype when 'f' then ' ' || confdeltype::text || confupdtype::text else '' end as name
          from pg_constraint join pg_class on pg_class.oid = conrelid
          where connamespace = 'public'::regnamespace and contype in ('c', 'f', 'x')
          union all
          select pg_class.relname || ': ' || unique_index.relname
          from pg_index
          join pg_class on pg_class.oid = indrelid
          join pg_class unique_index on unique_index.oid = indexrelid
          where indisunique and pg_class.relnamespace = 'public'::regnamespace
        `,
        "objects",
      )

      const declared = Array.flatMap(Record.values(relations), ({ table }) => constraintsOf(table))
      const actualNames = Array.map(actual, ({ name }) => name)
      assert.deepStrictEqual(Array.sort(declared, Order.String), Array.sort(actualNames, Order.String))
    }),
  )
})
