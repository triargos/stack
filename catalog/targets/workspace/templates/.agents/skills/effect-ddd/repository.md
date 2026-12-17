# Repository

The repository is the write side's port: it loads the state a command needs and stores the state `evolve` produced. It never sees an event: what an event means for the state is said once, in `evolve` ([model.md](model.md#commands)), and the use case publishes it ([use-cases.md](use-cases.md#service)). No generic update. The port lives in the domain, the adapter in `infrastructure/`; the adapter code below is the example's, on Prisma.

## Port

```ts
// absence/domain/absence-repository.ts
export type FindAbsenceByIdInput = { readonly organizationId: OrganizationId; readonly absenceId: AbsenceId }

// One write per kind of event, with the states it needs: a create has no state before.
export type InsertAbsenceInput = { readonly after: AbsenceState }
export type UpdateAbsenceInput = { readonly before: AbsenceState; readonly after: AbsenceState }

export type PurgeArchivedAbsencesInput = { readonly archivedBefore: DateTime.Utc }

export class AbsenceRepository extends Context.Service<AbsenceRepository, {
  findAbsenceById(input: FindAbsenceByIdInput): Effect.Effect<AbsenceState, AbsenceNotFoundError>
  insertAbsence(input: InsertAbsenceInput): Effect.Effect<void, AbsenceChangedConcurrentlyError>
  updateAbsence(input: UpdateAbsenceInput): Effect.Effect<void, AbsenceChangedConcurrentlyError>
  // archived and discarded rows, every organization: the retention sweep
  purgeArchivedAbsences(input: PurgeArchivedAbsencesInput): Effect.Effect<void>
}>()("AbsenceRepository") {}
```

- **One find, every state**: the find returns whatever state the row holds. Whether a command accepts it is the aggregate's (`Absence.narrow`, [use-cases.md](use-cases.md#service)), so a new command adds no find.
- Rejected: one narrowing find per `from` (`findActiveAbsenceById`). Each restated a command's `from` in SQL and raised the state errors itself, and the repository grew with every set of states.
- **Two writes, ever**: each stores `after`, guarded by `before`. A new event or command adds nothing here. No write deletes: withdraw is an update into a terminal state.
- **A purge is outside the aggregate**: it removes old terminal rows across organizations, decides nothing, publishes nothing, and dies on any failure.
- **One error**: every write fails the same way, when the row is not in the state `before` says: an id already taken on insert, no row matching the guard on update. Both mean another write came first, and the client recovers the same way (reload). A user-visible unique key the module has (`Organization.slug`) is its own domain error (`OrganizationAlreadyExistsError { slug }`) next to it on the write, declared per module, not per event.
- **Make illegal states unrepresentable.** Two methods with the states each needs, not one `save` over a pair of `Option<AbsenceState>`: the pair also allows `(None, None)`, which no event means, so the adapter would die on it and every use case wrap its state in `Option.some`.
- Rejected: one write per event (`publishAbsenceEvent(event)` mapped to SQL by tag): it stated each event's meaning twice, in `evolve` and in SQL, needed `previous…` fields on events for the guards, and grew the repository with every use case.

## Expected failures

The port declares no infrastructure errors. Each operation has one expected failure that becomes a domain error; every other failure dies.

| Operation | Expected failure | Becomes |
|---|---|---|
| find by id | no row | `AbsenceNotFoundError` |
| `insertAbsence` | id taken | `AbsenceChangedConcurrentlyError` |
| `updateAbsence` | no row matched the guard | `AbsenceChangedConcurrentlyError` |

Each operation catches its expected one from the host's client and dies on the rest (in the example, `PrismaRecordNotFoundError` and `PrismaUniqueConstraintError`; [Finds](#finds), [Writes](#writes)).

## Finds

```ts
// absence/infrastructure/prisma-absence-repository.ts
  const findAbsenceById = Effect.fn("PrismaAbsenceRepository.findAbsenceById")(
    function* ({ organizationId, absenceId }: FindAbsenceByIdInput) {
      const row = yield* prisma.absence.findUniqueOrThrow({ where: { id: absenceId, organizationId }, select: absenceSelect }).pipe(
        Effect.catchTag(
          "PrismaRecordNotFoundError",
          () => new AbsenceNotFoundError({ absenceId }),
          (error) => Effect.die(error),
        ),
      )
      return yield* Match.value(row.status).pipe(
        Match.when("draft", (): Effect.Effect<AbsenceState> => decodeDraftAbsence(row)),
        Match.when("active", () => decodeActiveAbsence(row)),
        Match.when("archived", () => decodeArchivedAbsence(row)),
        Match.when("discarded", () => decodeDiscardedAbsence(row)),
        Match.exhaustive,
      )
    },
  )
```

- Match `status` first, then decode with that status's state schema. Nothing decodes the full union: a row would then decode as the first state whose fields it has.
- `status` is an enum column, so the match is exhaustive and a new state doesn't compile until the find decodes it.
- A row whose state doesn't decode is corrupt: die.
- `organizationId` next to the unique `id` in `where`: another tenant's row is not found. A host with soft deletes adds `deletedAt: null` to every find and guard.

## Decoding rows

No row schemas. The client's query types the row; reshape it into the domain shape and decode with the domain schema. A row has no `_tag` and its own date type: the decode schema lets `_tag` be omitted, and dates become `DateTime.Utc` before the decode (the example's `withOptionalTag` and `dateTimeUtcFromDate`).

```ts
// absence/infrastructure/prisma-absence-repository.ts
// the columns are nullable, the states aren't: a null fails the decode
const RequiredDateTimeUtc = Schema.NullOr(Schema.DateTimeUtc).pipe(Schema.refine(Predicate.isNotNull))
const ActiveAbsenceFromFields = withOptionalTag(ActiveAbsence).mapFields((fields) => ({ ...fields, activatedAt: RequiredDateTimeUtc }))
…
const decodeActiveAbsence = (row: AbsenceRow) =>
  Schema.decodeEffect(ActiveAbsenceFromFields)({
    ...absenceFieldsFromRow(row),
    activatedAt: dateTimeUtcFromDate(row.activatedAt),
  }).pipe(Effect.orDie)
```

- `Schema.decodeEffect`, not `decodeUnknownEffect`: the input is typed as the schema's `Encoded`, so a reshape that misses or mistypes a field fails to compile. At runtime the decode still checks brands, the id pattern, and `DateTime`.
- A nullable column that a state requires: `NullOr(X).pipe(Schema.refine(Predicate.isNotNull))`. A `null` fails the decode and dies like any corrupt row. No branch before the decode.
- `…FromFields` marks the decode-only variants; the state schema stays the schema for everything else.

## Encoding states

The inverse of the decode: one row shape from each state, exhaustive over the states.

```ts
// absence/infrastructure/prisma-absence-repository.ts
const absenceRowFromState = (absence: AbsenceState): Prisma.AbsenceUncheckedCreateInput =>
  Match.valueTags(absence, {
    DraftAbsence: (absence) => ({ ...absenceColumnsFromFields(absence), status: AbsenceStatus.draft, activatedAt: null, archivedAt: null }),
    ActiveAbsence: (absence) => ({ ...absenceColumnsFromFields(absence), status: AbsenceStatus.active, activatedAt: DateTime.toDateUtc(absence.activatedAt), archivedAt: null }),
    ArchivedAbsence: (absence) => ({ ...absenceColumnsFromFields(absence), status: AbsenceStatus.archived, activatedAt: DateTime.toDateUtc(absence.activatedAt), archivedAt: DateTime.toDateUtc(absence.archivedAt) }),
    DiscardedAbsence: (absence) => ({ ...absenceColumnsFromFields(absence), status: AbsenceStatus.discarded, activatedAt: null, archivedAt: DateTime.toDateUtc(absence.archivedAt) }),
  })
```

- `Match.valueTags` over the states: a new state doesn't compile until it has a row shape.
- An enum column takes the enum member (`AbsenceStatus.draft`), not `"draft"`: `Match.valueTags` infers each branch on its own, so a bare literal widens to `string` and the row type rejects it.
- Every column is written, from the state. The state carries `updatedAt` and `evolve` sets it from the event, so the row is `after` and nothing else ([model.md](model.md#commands)).
- Convert every `DateTime.Utc` to the storage's date type (here `DateTime.toDateUtc`).

## Writes

```ts
// absence/infrastructure/prisma-absence-repository.ts
// the row the write must still find: before's identity and updatedAt
const absenceGuard = (before: AbsenceState) =>
  ({ id: before.absenceId, organizationId: before.organizationId, updatedAt: DateTime.toDateUtc(before.updatedAt) })

const insertAbsence = Effect.fn("PrismaAbsenceRepository.insertAbsence")(
  function* ({ after }: InsertAbsenceInput) {
    yield* prisma.absence.create({ data: absenceRowFromState(after), select: { id: true } }).pipe(
      Effect.catchTag(
        "PrismaUniqueConstraintError",
        () => new AbsenceChangedConcurrentlyError({ absenceId: after.absenceId }),
        (error) => Effect.die(error),
      ),
    )
  },
)

const updateAbsence = Effect.fn("PrismaAbsenceRepository.updateAbsence")(
  function* ({ before, after }: UpdateAbsenceInput) {
    yield* prisma.absence.update({ where: absenceGuard(before), data: absenceRowFromState(after), select: { id: true } }).pipe(
      Effect.catchTag(
        "PrismaRecordNotFoundError",
        () => new AbsenceChangedConcurrentlyError({ absenceId: before.absenceId }),
        (error) => Effect.die(error),
      ),
    )
  },
)

const purgeArchivedAbsences = Effect.fn("PrismaAbsenceRepository.purgeArchivedAbsences")(
  function* ({ archivedBefore }: PurgeArchivedAbsencesInput) {
    yield* prisma.absence.deleteMany({
      where: { status: { in: [AbsenceStatus.archived, AbsenceStatus.discarded] }, archivedAt: { lt: DateTime.toDateUtc(archivedBefore) } },
    }).pipe(Effect.orDie)
  },
)
```

- The guard is `before`'s identity and `updatedAt`. It catches every write between find and save, whatever field it touched, so events carry no `previous…` fields for the guard.
- The guard is part of the write, not a read and a check after it: no row matched → the expected failure ([Expected failures](#expected-failures)).
- One call each: insert, guarded update. Nothing is read back; a caller that needs the state after the write has `after`.
- A write publishes nothing. The use case publishes after it, not atomically; [Atomic events](#atomic-events) is the opt-in.
- Cost: `updatedAt` has millisecond precision, so two writes of one row within the same millisecond could pass each other's guard. A host that needs more adds a `version` column and guards on it instead.

## Atomic events

Opt-in. By default the use case writes, then publishes: a crash in between loses the event. When a host must never lose one, the use case stores the event in the same transaction as the write (an outbox) instead of publishing it. The transaction, the outbox, and the relay that delivers its rows are the host's mechanism; what must hold:

- The write and its event commit together, or neither does.
- The use case's error union doesn't change: a domain error inside the transaction rolls it back and comes out typed.
- Opt in per use case: the repository's writes stay as they are and join the host's transaction when one is open.
