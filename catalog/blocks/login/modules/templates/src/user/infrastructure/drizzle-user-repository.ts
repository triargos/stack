import { Db, DbLayer } from "@repo/db/db"
import { userTable } from "@repo/db/user-table"
import { UserId } from "@repo/domain/user"
import { UserRepository } from "@repo/domain/user-repository"
import { sql } from "drizzle-orm"
import { Array, DateTime, Effect, Layer, String } from "effect"
import { SecureRandom } from "effect/crypto"

const make = Effect.gen(function* () {
  const db = yield* Db
  const secureRandom = yield* SecureRandom.SecureRandom

  return UserRepository.of({
    findOrInsertUserByEmail: Effect.fn("DrizzleUserRepository.findOrInsertUserByEmail")(function* ({
      email,
    }) {
      const id = yield* secureRandom.uuidV7()
      const now = yield* DateTime.nowAsDate
      const name = String.replace(email, /@.*$/, "")

      const rows = yield* (
        db
          .insert(userTable)
          .values({ id, email, emailVerified: true, name, createdAt: now, updatedAt: now })
          // An update, though it changes nothing, returns the row that exists.
          .onConflictDoUpdate({ target: userTable.email, set: { email: sql`excluded.email` } })
          .returning({ id: userTable.id })
          .pipe(Effect.orDie)
      )

      const user = yield* Effect.fromOption(Array.head(rows)).pipe(Effect.orDie)

      return UserId.make(user.id)
    }),
  })
})

export const DrizzleUserRepositoryLayerNoDeps = Layer.effect(UserRepository, make)

export const DrizzleUserRepositoryLayer = DrizzleUserRepositoryLayerNoDeps.pipe(
  Layer.provide([DbLayer, SecureRandom.layerWebCrypto]),
)
