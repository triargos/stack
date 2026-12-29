import { Db, DbLayer } from "@repo/db/db"
import { userTable } from "@repo/db/user-table"
import { UserId } from "@repo/domain/user"
import { eq, sql } from "drizzle-orm"
import { Array, DateTime, Effect, Layer, String } from "effect"
import { SecureRandom } from "effect/crypto"
import { type User, Users } from "../application/users.ts"

const columns = { id: userTable.id, email: userTable.email, name: userTable.name }

const firstUser = (
  rows: ReadonlyArray<{ readonly id: string; readonly email: string; readonly name: string }>,
) => Array.head(Array.map(rows, (row): User => ({ ...row, id: UserId.make(row.id) })))

const make = Effect.gen(function* () {
  const db = yield* Db
  const secureRandom = yield* SecureRandom.SecureRandom

  return Users.of({
    findOrCreate: Effect.fn("DrizzleUsers.findOrCreate")(function* (email) {
      const id = yield* secureRandom.uuidV7()
      const now = yield* DateTime.nowAsDate
      const name = String.replace(email, /@.*$/, "")

      const rows = yield* (
        db
          .insert(userTable)
          .values({ id, email, emailVerified: true, name, createdAt: now, updatedAt: now })
          // An update, though it changes nothing, returns the row that exists.
          .onConflictDoUpdate({ target: userTable.email, set: { email: sql`excluded.email` } })
          .returning(columns)
      )

      return yield* Effect.fromOption(firstUser(rows))
    }, Effect.orDie),
    findById: Effect.fn("DrizzleUsers.findById")(function* (id) {
      const rows = yield* db.select(columns).from(userTable).where(eq(userTable.id, id))

      return firstUser(rows)
    }, Effect.orDie),
  })
})

export const DrizzleUsersLayerNoDeps = Layer.effect(Users, make)

export const DrizzleUsersLayer = DrizzleUsersLayerNoDeps.pipe(
  Layer.provide([DbLayer, SecureRandom.layerWebCrypto]),
)
