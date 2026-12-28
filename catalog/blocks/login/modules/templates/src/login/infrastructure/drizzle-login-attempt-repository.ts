import { Db, DbLayer } from "@repo/db/db"
import { loginAttemptTable } from "@repo/db/login-attempt-table"
import { EmailAddress } from "@repo/domain/email-address"
import {
  LOGIN_ATTEMPT_TRIES,
  LoginAttempt,
  type LoginAttemptId,
  OPEN_LOGIN_ATTEMPT_LIMIT,
} from "@repo/domain/login-attempt"
import { LoginAttemptRepository } from "@repo/domain/login-attempt-repository"
import { LoginAttemptExpiredError, LoginAttemptLimitExceededError } from "@repo/domain/login-error"
import { and, eq, gt, lte, sql } from "drizzle-orm"
import { Array, DateTime, Effect, Layer, Schema } from "effect"
import { EncryptionService } from "../../encryption/application/encryption-service.ts"
import { AesEncryptionServiceLayer } from "../../encryption/infrastructure/aes-encryption-service.ts"

const LoginAttemptRow = Schema.Struct({
  ...LoginAttempt.fields,
  email: EmailAddress,
  expiresAt: Schema.DateTimeUtcFromDate,
})

const codePlace = (loginAttemptId: LoginAttemptId) => `login_attempt.encrypted_code:${loginAttemptId}`

const isLimitExceeded = Schema.is(LoginAttemptLimitExceededError)

const make = Effect.gen(function* () {
  const db = yield* Db
  const encryption = yield* EncryptionService

  return LoginAttemptRepository.of({
    insertLoginAttempt: Effect.fn("DrizzleLoginAttemptRepository.insertLoginAttempt")(
      function* ({ after, now }) {
        const limit = OPEN_LOGIN_ATTEMPT_LIMIT

        // One at a time per address: parallel requests would all count the same rows.
        yield* db.execute(sql`select pg_advisory_xact_lock(hashtext(${after.email}))`).pipe(Effect.orDie)
        yield* db
          .delete(loginAttemptTable)
          .where(lte(loginAttemptTable.expiresAt, DateTime.toDateUtc(now)))
          .pipe(Effect.orDie)

        yield* db.$count(loginAttemptTable, eq(loginAttemptTable.email, after.email)).pipe(
          Effect.orDie,
          Effect.filterOrFail(
            (open) => open < limit,
            () => LoginAttemptLimitExceededError.make({ limit }),
          ),
        )

        const encryptedCode = yield* encryption.encrypt({
          text: after.code,
          place: codePlace(after.loginAttemptId),
        })

        yield* db
          .insert(loginAttemptTable)
          .values({
            id: after.loginAttemptId,
            email: after.email,
            encryptedCode,
            triesLeft: LOGIN_ATTEMPT_TRIES,
            expiresAt: DateTime.toDateUtc(after.expiresAt),
          })
          .pipe(Effect.orDie)
      },
      db.transaction,
      Effect.catchIf((error) => !isLimitExceeded(error), Effect.die),
    ),
    takeLoginAttemptTry: Effect.fn("DrizzleLoginAttemptRepository.takeLoginAttemptTry")(function* ({
      loginAttemptId,
      now,
    }) {
      const rows = yield* db
        .update(loginAttemptTable)
        .set({ triesLeft: sql`${loginAttemptTable.triesLeft} - 1` })
        .where(
          and(
            eq(loginAttemptTable.id, loginAttemptId),
            gt(loginAttemptTable.triesLeft, 0),
            gt(loginAttemptTable.expiresAt, DateTime.toDateUtc(now)),
          ),
        )
        .returning({
          loginAttemptId: loginAttemptTable.id,
          email: loginAttemptTable.email,
          encryptedCode: loginAttemptTable.encryptedCode,
          expiresAt: loginAttemptTable.expiresAt,
        })
        .pipe(Effect.orDie)

      const row = yield* Array.head(rows).pipe(Effect.fromOption(() => LoginAttemptExpiredError.make({})))

      const code = yield* encryption.decrypt({
        encrypted: row.encryptedCode,
        place: codePlace(loginAttemptId),
      })

      return yield* Schema.decodeEffect(LoginAttemptRow)({ ...row, code }).pipe(Effect.orDie)
    }),
    finishLoginAttempt: Effect.fn("DrizzleLoginAttemptRepository.finishLoginAttempt")(function* ({
      loginAttemptId,
    }) {
      yield* db
        .delete(loginAttemptTable)
        .where(eq(loginAttemptTable.id, loginAttemptId))
        .returning({ id: loginAttemptTable.id })
        .pipe(
          Effect.orDie,
          Effect.filterOrFail(Array.isReadonlyArrayNonEmpty, () => LoginAttemptExpiredError.make({})),
        )
    }),
  })
})

export const DrizzleLoginAttemptRepositoryLayerNoDeps = Layer.effect(LoginAttemptRepository, make)

export const DrizzleLoginAttemptRepositoryLayer = DrizzleLoginAttemptRepositoryLayerNoDeps.pipe(
  Layer.provide([DbLayer, AesEncryptionServiceLayer]),
)
