# Testing

Start with the behavior that would hurt to lose. For “archive a reason”, a successful write alone misses half the story.

| Question | Smallest useful check |
| --- | --- |
| Can a manager archive it? | Call the pure function with a fixed instant. Check the archived value and time. |
| Can another member do it? | Change the actor. Check the forbidden error. |
| What will parents see? | Query the real adapter. The picker omits the reason and an existing absence still shows its name. |
| Can another organization reach it? | Try the same ID under a different organization. Check the read and verify the original row stays unchanged after a write attempt. |
| What if two people archive it? | Exercise the guarded write. Check the second outcome and, where required, that only one event committed. |

Choose the rows relevant to the change. Test each policy where it is decided.

## Plain functions need plain values

Build a valid example with the domain constructors. Vary one fact at a time. For a time limit, check the exact boundary and the first instant outside it. A domain test needs no database, clock service, or event history.

## Workflows need their dependencies

Call the use case directly. Supply a test layer at the edge, just as a job supplies its live layer.

```ts
it.effect('archives the selected reason', () =>
  Effect.gen(function* () {
    const request = yield* givenActiveReasonWithManager
    yield* archiveAbsenceReason(request)

    const repository = yield* AbsenceReasonRepository
    const saved = yield* repository.findAbsenceReasonById({
      organizationId: request.organizationId,
      absenceReasonId: request.absenceReasonId,
    })
    expect(saved._tag).toBe('ArchivedAbsenceReason')
  }).pipe(Effect.provide(TestLayer)),
)
```

The fixture and the assertion share one provided repository. Use a controllable adapter for a conflict followed by a changed decision. Use a real test database for constraints, visibility, rollback, and concurrency guards. Exercise the HTTP boundary when the behavior depends on middleware, error mapping, or retry semantics.
