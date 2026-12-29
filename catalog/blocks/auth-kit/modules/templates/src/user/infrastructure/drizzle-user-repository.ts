import type { User } from "@repo/contract/identity"
import { Db, DbLayer } from "@repo/db/db"
import { userTable } from "@repo/db/user-table"
import { UserId } from "@repo/domain/user"
import { eq, type SQL, sql } from "drizzle-orm"
import { Array, DateTime, Effect, Layer, String } from "effect"
import { SecureRandom } from "effect/crypto"
import { UserRepository } from "../application/user-repository.ts"

const columns = { id: userTable.id, email: userTable.email, name: userTable.name }

type UserRow = Pick<typeof userTable.$inferSelect, keyof typeof columns>

const firstUser = (rows: ReadonlyArray<UserRow>) =>
  Array.head(Array.map(rows, (row): User => ({ ...row, id: UserId.make(row.id) })))

const make = Effect.gen(function* () {
  const db = yield* Db
  const secureRandom = yield* SecureRandom.SecureRandom

  const findUser = (condition: SQL) =>
    db.select(columns).from(userTable).where(condition).pipe(Effect.map(firstUser), Effect.orDie)

  return UserRepository.of({
    findById: (id) => findUser(eq(userTable.id, id)).pipe(Effect.withSpan("DrizzleUserRepository.findById")),
    findByEmail: (email) =>
      findUser(eq(userTable.email, email)).pipe(Effect.withSpan("DrizzleUserRepository.findByEmail")),
    findOrCreate: Effect.fn("DrizzleUserRepository.findOrCreate")(function* (email) {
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
  })
})

export const DrizzleUserRepositoryLayerNoDeps = Layer.effect(UserRepository, make)

export const DrizzleUserRepositoryLayer = DrizzleUserRepositoryLayerNoDeps.pipe(
  Layer.provide([DbLayer, SecureRandom.layerWebCrypto]),
)
