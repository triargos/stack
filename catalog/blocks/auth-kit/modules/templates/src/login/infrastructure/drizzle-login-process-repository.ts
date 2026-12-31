import { LoginProcess, LoginProcessRepository, LoginStep } from "@repo/auth-kit/login-process"
import { Db, DbLayer } from "@repo/db/db"
import { loginProcessTable } from "@repo/db/login-process-table"
import { and, eq, lt, sql } from "drizzle-orm"
import { Array, DateTime, Effect, Layer, Option, Schema } from "effect"
import { EncryptionService } from "../../encryption/application/encryption-service.ts"
import { AesEncryptionServiceLayer } from "../../encryption/infrastructure/aes-encryption-service.ts"

const DAYS_KEPT = 30

const Steps = LoginStep.pipe(Schema.Array, Schema.toCodecJson)

const make = Effect.gen(function* () {
  const db = yield* Db
  const encryption = yield* EncryptionService

  const createLoginProcessFromRow = Effect.fnUntraced(function* (row: typeof loginProcessTable.$inferSelect) {
    const challenge = yield* encryption.decrypt(Schema.Json, row.encryptedChallenge)
    const steps = yield* Schema.decodeUnknownEffect(Steps)(row.steps)

    return LoginProcess.make({
      id: row.id,
      method: row.method,
      challenge,
      startedAt: DateTime.fromDateUnsafe(row.startedAt),
      steps,
    })
  })

  const createLoginProcessFromFirst = (rows: ReadonlyArray<typeof loginProcessTable.$inferSelect>) =>
    Array.head(rows).pipe(Option.map(createLoginProcessFromRow), Effect.transposeOption)

  const deleteOldLoginProcesses = Effect.gen(function* () {
    const now = yield* DateTime.now
    const oldest = now.pipe(DateTime.subtract({ days: DAYS_KEPT }), DateTime.toDateUtc)
    yield* db.delete(loginProcessTable).where(lt(loginProcessTable.startedAt, oldest))
  })

  return LoginProcessRepository.of({
    createLoginProcess: Effect.fn("DrizzleLoginProcessRepository.createLoginProcess")(function* (
      loginProcess,
    ) {
      const encryptedChallenge = yield* encryption.encrypt(Schema.Json, loginProcess.challenge)
      const steps = yield* Schema.encodeEffect(Steps)(loginProcess.steps)

      yield* deleteOldLoginProcesses
      yield* db.insert(loginProcessTable).values({
        id: loginProcess.id,
        method: loginProcess.method,
        encryptedChallenge,
        startedAt: DateTime.toDateUtc(loginProcess.startedAt),
        steps,
      })
    }, Effect.orDie),

    findLoginProcess: Effect.fn("DrizzleLoginProcessRepository.findLoginProcess")(function* (loginProcessId) {
      const rows = yield* db.select().from(loginProcessTable).where(eq(loginProcessTable.id, loginProcessId))

      return yield* createLoginProcessFromFirst(rows)
    }, Effect.orDie),

    // One statement, so that the database adds the steps of parallel requests one after the other.
    appendLoginStep: Effect.fn("DrizzleLoginProcessRepository.appendLoginStep")(function* (
      loginProcessId,
      step,
    ) {
      const { id, steps } = loginProcessTable
      const added = yield* Schema.encodeEffect(Steps)([step])
      const isOpen = sql`not ${steps} @> '[{"_tag": "SessionCreated"}]'`

      const rows = yield* db
        .update(loginProcessTable)
        .set({ steps: sql`${steps} || ${sql.param(added, steps)}::jsonb` })
        .where(and(eq(id, loginProcessId), isOpen))
        .returning()

      return yield* createLoginProcessFromFirst(rows)
    }, Effect.orDie),
  })
})

export const DrizzleLoginProcessRepositoryLayerNoDeps = Layer.effect(LoginProcessRepository, make)

export const DrizzleLoginProcessRepositoryLayer = DrizzleLoginProcessRepositoryLayerNoDeps.pipe(
  Layer.provide([DbLayer, AesEncryptionServiceLayer]),
)
