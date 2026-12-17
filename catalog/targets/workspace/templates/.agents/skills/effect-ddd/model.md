# Model

The model is the core type's lifecycle as one aggregate: one schema per state, one command per use case, one event per command, and per command an `.on` that decides the event and evolves the state. Get the states right: each holds exactly the fields it guarantees, so a command on a wrong state doesn't compile. Pure: no services, no I/O.

## Ids

Each core type has a branded id with a schema and a generator, in its own file, not `absence.ts`: errors, the repository, views, and other modules import it without loading the aggregate. The format and the generator are the host's: brand what it already uses. The example brands a prefixed cuid2:

```ts
// absence/domain/absence-id.ts
export const AbsenceId = prefixedId("abs").pipe(Schema.brand("AbsenceId"))
export type AbsenceId = typeof AbsenceId.Type
export const generateAbsenceId = (): AbsenceId => AbsenceId.make(createPrefixedId("abs"))
```

- Ids of other modules (`OrganizationId`, `UserId`) are their brands; reference them, never redefine them.
- Identity is hybrid: the client may send the id (optimistic UI, idempotent retries); otherwise the create use case calls `generateAbsenceId()`. A taken id is a create that lost a race: `AbsenceChangedConcurrentlyError` ([repository.md](repository.md#port)).

## The aggregate

One file, `domain/absence.ts`: the states, their refusals, the events, and the commands, in that order (each names the ones before it), then `Aggregate.make`.

```ts
// absence/domain/absence.ts
const absenceFields = {
  absenceId: AbsenceId, organizationId: OrganizationId, creatorId: UserId, assigneeId: UserId, period: Period,
  createdAt: Schema.DateTimeUtc, updatedAt: Schema.DateTimeUtc,
}
const absenceEventFields = { absenceId: AbsenceId, organizationId: OrganizationId, actorId: UserId, occurredOn: Schema.DateTimeUtc }

export class DraftAbsence     extends Schema.Opaque<DraftAbsence>()(Schema.TaggedStruct("DraftAbsence",     { ...absenceFields })) {}
export class ActiveAbsence    extends Schema.Opaque<ActiveAbsence>()(Schema.TaggedStruct("ActiveAbsence",    { ...absenceFields, activatedAt: Schema.DateTimeUtc })) {}
// …one per state

export class AbsenceStillDraftError      extends Aggregate.Refusal<AbsenceStillDraftError>()("AbsenceStillDraftError", [DraftAbsence], { absenceId: AbsenceId }) {}
export class AbsenceAlreadyArchivedError extends Aggregate.Refusal<AbsenceAlreadyArchivedError>()("AbsenceAlreadyArchivedError", [ArchivedAbsence, DiscardedAbsence], { absenceId: AbsenceId }) {}
// …one per state, or per states that read the same

export class AbsenceArchivedEvent extends Schema.Opaque<AbsenceArchivedEvent>()(Schema.TaggedStruct("AbsenceArchivedEvent", { ...absenceEventFields })) {}
// …one per command

export class ArchiveAbsenceCommand extends Aggregate.Command<ArchiveAbsenceCommand>()("ArchiveAbsenceCommand", {
  input: { actor: AbsenceActor },
  event: AbsenceArchivedEvent,
  rejects: [AbsenceForbiddenError, AbsenceOngoingError],
}) {}
// …one per use case

export type EditableAbsence = DraftAbsence | ActiveAbsence

export const Absence = Aggregate.make("Absence", {
  id: AbsenceId,
  states: { DraftAbsence, ActiveAbsence, ArchivedAbsence, DiscardedAbsence },
  commands: {
    DraftAbsenceCommand, RescheduleAbsenceCommand, ReassignAbsenceCommand, ActivateAbsenceCommand, ArchiveAbsenceCommand, WithdrawAbsenceCommand,
  },
  refused: [AbsenceStillDraftError, AbsenceAlreadyActiveError, AbsenceAlreadyArchivedError],
})
  // …one .create or .on per command
  .build()

export type AbsenceState = Aggregate.State<typeof Absence>
export type AbsenceEvent = Aggregate.Event<typeof Absence>
```

- States and events are `class X extends Schema.Opaque<X>()(Schema.TaggedStruct("X", {…})) {}`; commands are `Aggregate.Command<X>()("X", { input, event, rejects })`, the same over `input`. The class only names the type: hovers and errors print `ActiveAbsence`, not the struct. Values stay plain objects built with `X.make`: no `new`, no methods.
- One state per schema, with exactly the fields that state guarantees. Name states and unions of states as in [naming.md](naming.md): the fact the find checked.
- `AbsenceState` (every state) and `AbsenceEvent` are derived from the aggregate, never written: a second list next to `states:` drifts. A union of some states (`EditableAbsence`) is written.
- The plain name is the type's normal case, when it has one: `type Template = LookupTemplate | FilingTemplate` beside `DeletedTemplate`. A find and its type then say the same word (`findTemplateById` returns `Template`), and only the exception carries one (`DeletedTemplate`, `findDeletedTemplateById`). Never a filler word for the normal case (`LiveTemplate`, `ExistingTemplate`); a word that states a fact stays (`ActiveDevice`: not revoked). When the union is also needed as a schema value, the value is `TemplateSchema`: the plain value name is the aggregate.
- Nothing removes a row. Withdraw is a command that ends in a terminal state, and terminal states split by the data they hold: `ArchivedAbsence` keeps `activatedAt`, `DiscardedAbsence` (a withdrawn draft) never had one. A purge of old terminal rows is a repository method outside the aggregate ([repository.md](repository.md#port)).
- Events are past tense + `Event`, one per command. Common fields: `absenceId`, `organizationId`, `actorId` (with an actor, [access.md](access.md)), `occurredOn`, plus what subscribers need (`previousPeriod` on reschedule). Serialize through the event schema (`Absence.events.AbsenceArchivedEvent`), never `JSON.stringify`.
- The core type is what the domain decides on, so it carries the status. A status one level above the rules is the wrong core type: rules about each child but the status on the parent, one child can't be accepted or withdrawn alone, a bridge loops over the children. Split the parent into one core type per child.

## Commands

One call per command, in lifecycle order: `.create(Command, { decide, evolve })` for a command that brings the core type into being, `.on(from, Command, { decide, evolve })` for every other, then `.build()`. The command brings its event:

```ts
// absence/domain/absence.ts
  .create(DraftAbsenceCommand, {
    decide: …,
    evolve: ({ event }) => DraftAbsence.make({
      absenceId: event.absenceId, organizationId: event.organizationId, creatorId: event.creatorId,
      assigneeId: event.assigneeId, period: event.period, createdAt: event.occurredOn, updatedAt: event.occurredOn,
    }),
  })
  .on([DraftAbsence, ActiveAbsence], RescheduleAbsenceCommand, {
    decide: …,
    evolve: ({ absence, event }) => ({ ...absence, period: event.period, updatedAt: event.occurredOn }),
  })
  …
  .on([ActiveAbsence], ArchiveAbsenceCommand, {
    decide: ({ absence, command, now }) => Result.gen(function* () {
      yield* checkRules([onlyCreatorOrPermittedCanEditRule, cannotArchiveWhileOngoingRule], { absence, actor: command.actor, now })
      return AbsenceArchivedEvent.make({
        absenceId: absence.absenceId, organizationId: absence.organizationId, actorId: command.actor.userId, occurredOn: now,
      })
    }),
    evolve: ({ absence, event }) => ArchivedAbsence.make({ ...absence, archivedAt: event.occurredOn, updatedAt: event.occurredOn }),
  })
  .on([DraftAbsence, ActiveAbsence], WithdrawAbsenceCommand, {
    decide: …,
    evolve: {
      DraftAbsence:  ({ absence, event }) => DiscardedAbsence.make({ ...absence, archivedAt: event.occurredOn, updatedAt: event.occurredOn }),
      ActiveAbsence: ({ absence, event }) => ArchivedAbsence.make({ ...absence, archivedAt: event.occurredOn, updatedAt: event.occurredOn }),
    },
  })
  .build()
```

- `from` lists the states that accept the command, written out at each `.on`, never a shared constant. A create has no `from`: no state exists yet, and there is no initial state value. A wrong state/command pair at `Absence.decide` doesn't compile. A found state the command doesn't accept is the use case's `Absence.narrow`: it fails with that state's refusal.
- One event per command; two commands never decide the same event, so replay can tell their evolves apart. A command that ends in two states (withdraw) is one command with an evolve per state.
- `.build()` fails to compile while a command has no `.create` or `.on`, a state is returned by no evolve, two commands decide the same event, a state has no refusal in `refused` or two, a decide's errors differ from its command's `rejects`, or a command's `rejects` refuse a state its `from` accepts; the error at `.build()` names them.
- `decide` is pure: `Result.gen`, never `Effect.gen`. Order: the rules in one `checkRules([…], input)` call with the input written out ([rules.md](rules.md)) → value construction (`yield* createPeriod(…)`) → `X.make` of the event. A decide without a rule or a constructor returns the bare event, and the use case calls it without `Effect.fromResult`.
- A fact loaded by I/O travels on the command as a required field (`assigneeIsOrganizationMember`), so a use case that forgets to load it doesn't compile.
- The command declares its errors: `rejects` lists its rule and value errors, and `.build()` checks them against what the decide returns, both ways. Everything that imports the command (HTTP, the client) knows its errors without the aggregate. A change then shows where they are written out: the use case's signature and the exhaustive HTTP mapper.
- A refusal in `rejects` overrides the state's refusal for that command (`AbsenceNotYetActiveError` where the state's reads wrong); it may refuse only states the command's `from` leaves out.
- Cost: a command's contract and its handler live in two places; the compiler points at `.build()` when they differ.
- `evolve` is one function for every `from` state, or a record with exactly one handler per `from` state when the states end differently (withdraw). It gets the state without its tag. It trusts `decide`: it checks no rule and never fails.
- `evolve` returns one of two things, never a hand-written `_tag`:
  - the next state, built with `X.make({ ...absence, … })`: the spread copies the fields, and `make` drops those the target lacks;
  - only the state's fields, `{ ...absence, period, updatedAt }`: the state stays, and the lib decodes the fields with that state's schema. A field the state lacks is a type error.
- `evolve` is the one statement of what each event means for the state. Every evolve sets `updatedAt: event.occurredOn`: the state after it is exactly the row the repository stores, behind the guard `before.updatedAt` ([repository.md](repository.md#writes)); the repository never sees the event.
- A system intent (a nightly job, another module's event) has no actor: see the trigger table in [access.md](access.md).
- Cost: `{ ...absence }` into another state's `X.make` silently drops the fields the target lacks (`activatedAt` into `DiscardedAbsence`). Check that the drop is the one you mean.
- Cost: a record evolve names its states twice, in `from` and as keys (the lib keeps them equal). Reach for it only when the states end differently.

## Aggregate.make

`Aggregate.make` is the `aggregate` helper: `shadcn@latest add timzolleis/effect-ddd/aggregate`. Its tests live in the reference repo, github.com/timzolleis/effect-ddd-example.

| Surface | Gives |
|---|---|
| `Aggregate.Command<X>()(tag, { input, event, rejects })` | a command schema over `input`, carrying its event and rule errors |
| `Aggregate.Refusal<X>()(tag, states, fields)` | an error for the states it refuses; its fields are fields of every one of them, taken from the found state |
| `Aggregate.make(name, { id, states, commands, refused })` | the builder; `refused` holds exactly one refusal per state |
| `.create(Command, { decide, evolve })` | a command with no state yet; `decide` gets `{ command, now }`, `evolve` gets `{ event }` |
| `.on(from, Command, { decide, evolve })` | a command accepted in the `from` states; `decide` gets `{ absence, command, now }`, `evolve` gets `{ absence, event }` |
| `.build()` | the aggregate, once every command is registered |
| `Absence.narrow(Command, absence)` | `Result` of the state as one the command accepts, or the refusal of the state it found |
| `Absence.decide({ absence, command, now })` | what the command's decide returns; no `absence` for a create |
| `Absence.evolve({ absence, event })` | the next state of that state: an `ActiveAbsence` in returns the state its evolve gives for `ActiveAbsence`; no `absence` for a create's event |
| `Absence.states`, `.commands`, `.events` | the schemas by tag |
| `Aggregate.State`, `.Event` | the same, as types: `type AbsenceState = Aggregate.State<typeof Absence>` |

## Value objects

A constructor returns a `Result`; a question about the value is a plain function.

- A value's constraint lives on its schema once, and payloads, states, and views decode with it: `AbsenceReasonName = Schema.Trimmed.check(Schema.isNonEmpty(), Schema.makeFilter(hasOnlyNameCharacters)).pipe(Schema.brand("AbsenceReasonName"))`. No twin (`NewAbsenceReasonName`, `AbsenceReasonNameInput`) with more or fewer checks.
- Equality other than `===` is an `Equivalence` beside the schema, not a normalize or key function: `AbsenceReasonNameEquivalence = Equivalence.mapInput(Equivalence.String, (name: string) => name.toLowerCase())`. It folds only what the schema leaves open: a trimmed name needs no `trim`.

```ts
// absence/domain/period.ts
export const createPeriod = ({ from, to }: { readonly from: DateTime.Utc; readonly to: DateTime.Utc }): Result.Result<Period, PeriodInvalidError> =>
  DateTime.isLessThan(from, to) ? Result.succeed({ from, to }) : Result.fail(new PeriodInvalidError({ from, to }))

// from <= now < to. Not DateTime.between: it includes both ends.
export const isPeriodOngoingAt = ({ period, now }: { readonly period: Period; readonly now: DateTime.Utc }): boolean =>
  DateTime.isGreaterThanOrEqualTo(now, period.from) && DateTime.isLessThan(now, period.to)
```

## Time

- `DateTime.Utc` (`Schema.DateTimeUtc`) in states, events, errors, views, and HTTP. `Date` exists only at the storage adapter ([repository.md](repository.md)).
- `Utc`, not `Zoned`, until a rule depends on local calendar days.
- `now` comes from `DateTime.now` in the use case (it reads `Clock`, so tests use `TestClock`).
- Compare with `DateTime.isLessThan` and friends, never `<` or `===`. Write intervals out (`from <= now < to`); `DateTime.between` includes both ends.
- An instant that a rule checks and an error reports is one function: `absenceEditableUntil = (absence) => DateTime.add(absence.createdAt, { hours: 1 })`.

## Domain errors

```ts
// absence/domain/absence-error.ts
export class AbsenceEditWindowClosedError extends Data.TaggedError("AbsenceEditWindowClosedError")<{
  readonly absenceId: AbsenceId; readonly createdAt: DateTime.Utc; readonly editableUntil: DateTime.Utc
}> {}
```

- `Data.TaggedError` with rich context (ids, state, dates) for traces. Not a schema, so no endpoint can return one to a client.
- Rule and value errors are `Data.TaggedError`; refusals are `Aggregate.Refusal`, a schema error, beside the states in `absence.ts` (they name the states, and `absence-error.ts`'s union imports them).
- Refusals name the actual state relative to the one-way lifecycle: *still* = not far enough, *already* = past it. `Absence.narrow` raises them for every command, so they read right for every command; one that doesn't overrides it in its `rejects`.
- A race between find and write is typed (`AbsenceChangedConcurrentlyError`, 409), a create whose id is already taken included: the client recovers by reloading.
- `AbsenceError`, the union of all domain errors, exists only for the exhaustive HTTP mapper.
