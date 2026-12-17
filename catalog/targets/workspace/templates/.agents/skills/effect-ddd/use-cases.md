# Use cases

A use case is one intent: who wants to do what, in the domain's words ("a member archives an absence whose period has ended"). The module is built around them; everything else serves one.

```text
use case     A member archives an absence whose period has ended.
service      ArchiveAbsenceService.archiveAbsence(ArchiveAbsenceRequest { organizationId, actor, absenceId })
command      ArchiveAbsenceCommand { actor }, from: [ActiveAbsence]
event        AbsenceArchivedEvent
entry points AbsenceController.archiveAbsence; a job, a listener
```

## Cutting use cases

- Name the intent, not the data change: `archiveAbsence`, not `updateAbsenceStatus`. A generic update hides which rules apply.
- A form that edits the entity's own content under one set of rules is one use case, `update<Type>` (`updateAbsenceReason`). Split it only when a field gets its own rule, permission, or consumer.
- Same intent, different permission: one use case; the difference is an actor flag (`mayEditOthersAbsences`).
- Different intents: separate use cases, even when they share states and rules (reschedule and reassign).
- Nothing deletes a row: removing is a command into a terminal state (withdraw), and a retention purge is a repository method, not a use case.
- A read is not a use case; it is a view ([views.md](views.md)).

## Service

One `Context.Service` per use case. Every one is the same six steps: the find, `Absence.narrow` to the states the command accepts, `Absence.decide` with the command built in place, `Absence.evolve`, the write with the state before and after, publish. A create has no find: `Absence.decide({ command, now })`, then `insertAbsence({ after: Absence.evolve({ event }) })`; every other use case calls `updateAbsence({ before, after })` ([repository.md](repository.md#port)). Publish after the write, so a failed write publishes nothing; the two are not atomic unless the host opts in ([repository.md](repository.md#atomic-events)). A use case holds no permission check: the decide's rule reads the actor's flag ([rules.md](rules.md)). Loads run in order; run them in parallel only after the narrow, and only when a span shows the time it saves.

```ts
// absence/application/archive-absence-service.ts
export type ArchiveAbsenceRequest = { readonly organizationId: OrganizationId; readonly actor: AbsenceActor; readonly absenceId: AbsenceId }

export class ArchiveAbsenceService extends Context.Service<ArchiveAbsenceService, {
  archiveAbsence(request: ArchiveAbsenceRequest): Effect.Effect<void,
    | AbsenceNotFoundError | AbsenceStillDraftError | AbsenceAlreadyArchivedError
    | AbsenceForbiddenError | AbsenceOngoingError
    | AbsenceChangedConcurrentlyError>
}>()("ArchiveAbsenceService") {
  static layerNoDeps = Layer.effect(ArchiveAbsenceService, Effect.gen(function* () {
    const absenceRepository = yield* AbsenceRepository
    const domainEvents = yield* DomainEvents
    return ArchiveAbsenceService.of({
      archiveAbsence: Effect.fn("ArchiveAbsenceService.archiveAbsence")(function* ({ organizationId, actor, absenceId }) {
        const now = yield* DateTime.now
        const foundAbsence = yield* absenceRepository.findAbsenceById({ organizationId, absenceId })
        const absence = yield* Effect.fromResult(Absence.narrow(ArchiveAbsenceCommand, foundAbsence))
        const event = yield* Effect.fromResult(Absence.decide({ absence, command: ArchiveAbsenceCommand.make({ actor }), now }))
        yield* absenceRepository.updateAbsence({ before: absence, after: Absence.evolve({ absence, event }) })
        yield* domainEvents.publishDomainEvent(event)
      }),
    })
  }))

  static layer = ArchiveAbsenceService.layerNoDeps.pipe(Layer.provide(PrismaAbsenceRepository.layer))
}
```

## Requests and commands

- "Command" is the domain command (`ArchiveAbsenceCommand`, [model.md](model.md#commands)). The use case's input is `ArchiveAbsenceRequest`: a plain readonly type in the service's file, the same for every entry point (controller, listener, job).
- The use case builds the command from the request and the facts it loaded; the request never enters the domain.
- The written signature lists the errors of the find, the narrow (the refusals of the states the command doesn't accept), the decide (the command's `rejects`), and the write. A new rule's error goes into `rejects` first; the signature then fails to compile until it lists it.
- A use case returns `void` or the new id. Read shapes never enter the write side.
- A decide that finds nothing to do (an edit that changes nothing, an archive already done) fails with its error (`AbsenceUnchangedError`, `AbsenceAlreadyArchivedError`), and the use case lets it through: no `catchTag`, and no step defined before the decide that uses it. Each entry point says what the outcome means for it: the controller catches it and answers the current view ([http.md](http.md#controller)), a job goes on. Caught inside the use case, every caller gets the same answer, and one that needs to know has to work it out again (comparing revisions).

### Concurrent change

An update that loses the race (`AbsenceChangedConcurrentlyError` from `updateAbsence`: another write landed between the find and the save) is retried in the use case, from the find: every caller wants the retry, and the find sees the other write. The retry is bounded; past it the error surfaces.

```ts
archiveAbsence: Effect.fn("ArchiveAbsenceService.archiveAbsence")(function* (request) { /* find → decide → evolve → save → publish */ },
  Effect.retry({ while: (error) => error._tag === "AbsenceChangedConcurrentlyError", times: 2 }),
),
```

A create's id that is already taken is not a concurrent change: it is a retried request (idempotency, at the HTTP edge) or someone else's id. The retry makes the use case more than the five steps, so it gets one mock test ([testing.md](testing.md)).

## Facts about the target

- The use case loads them and puts them on the command (`OrganizationMembers.isOrganizationMember` → `assigneeIsOrganizationMember`).
- The fact's shape is what it can be. A boolean when it has two outcomes that both mean something (`assigneeIsOrganizationMember`). A tagged union when one case makes the question moot (`AssigneeEligibility = OpenToEveryone | InAllowedTeam | OutsideAllowedTeams`: an absence open to everyone asks no team). An `Option` of the other record when a rule needs it (`overlappingAbsence: Option<ReportedAbsence>` → `AbsencesOverlapError { absenceId }`; [rules.md](rules.md)).
- A fact loaded with branching I/O is a port in the domain, named after the fact (`AssigneeEligibilities.findAssigneeEligibility`), with an adapter in `infrastructure/`; never a `load…` helper in `application/`.
- Load every time, even when the actor wouldn't need it (`mayAssignAnyone`): skipping the call moves the rule into the use case.
- Load after the narrow, so a missing or refused state answers before anything about the target.

```text
ReassignAbsenceService.reassignAbsence({ organizationId, actor, absenceId, assigneeId })
├─ AbsenceRepository.findAbsenceById({ organizationId, absenceId })
│    : Effect<AbsenceState, AbsenceNotFoundError>
├─ Absence.narrow(ReassignAbsenceCommand, absence)
│    : Result<EditableAbsence, AbsenceAlreadyArchivedError>
├─ OrganizationMembers.isOrganizationMember({ organizationId, userId: assigneeId })
│    : Effect<boolean>   → assigneeIsOrganizationMember
├─ Absence.decide({ absence, command: ReassignAbsenceCommand.make({ actor, assigneeId, assigneeIsOrganizationMember }), now })
│    : Result<AbsenceReassignedEvent, AbsenceForbiddenError | AssigneeNotInOrganizationError | AbsenceEditWindowClosedError>
│  └─ checkRules([onlyCreatorOrPermittedCanEditRule, …, editOnlyInFirstHourRule], { absence, actor: command.actor, …, now })
├─ Absence.evolve({ absence, event }): EditableAbsence
├─ AbsenceRepository.updateAbsence({ before, after })
│    : Effect<void, AbsenceChangedConcurrentlyError>
└─ DomainEvents.publishDomainEvent(event): Effect<void>
```
