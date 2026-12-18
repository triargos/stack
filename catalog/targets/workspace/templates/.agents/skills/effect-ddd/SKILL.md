---
name: effect-ddd
description: Design, implement, and review Effect 4 TypeScript features. Use for domain decisions, application workflows, repositories, HTTP handlers, and their tests.
---

# Effect DDD

Start with a sentence a person using the product would recognize.

> A manager archives a reason so parents can no longer choose it. Existing absences still show the reason.

That last sentence matters. It tells us what to keep, which list should change, and what to test. Find out what the user means before choosing types. Ask about missing behavior when different answers would change the design.

## Give each idea a home

| Question | Usual home |
| --- | --- |
| What makes a name valid? | A schema |
| May this person archive this reason? | A pure function returning `Result` |
| What do we need to load and save? | An `Effect.fn` use case |
| What talks to the database? | A repository behind a `Context.Service` |
| Which implementation do we run? | A `Layer` at the entry point |
| What can a parent choose? | A scoped view |

Use only the pieces the story needs. A calculation can be a function. A read can be a query. Give separate intentions separate names, even when they update the same column. Keep one edit together while its fields share the same rules.

## One small example

These snippets illustrate a new state-based write. Follow the host's existing contracts when changing a feature, including any required events.

In the domain, take the facts as values. Return what becomes true.

```ts
export const archive = ({ reason, actor, now }: {
  readonly reason: ActiveAbsenceReason
  readonly actor: AbsenceReasonActor
  readonly now: DateTime.Utc
}) =>
  Result.gen(function* () {
    yield* onlyPermittedCanManageRule({ actor })
    return ArchivedAbsenceReason.make({
      ...reason,
      _tag: 'ArchivedAbsenceReason',
      archivedAt: now,
    })
  })
```

In the application, gather those facts and carry out the decision.

```ts
export const archiveAbsenceReason = Effect.fn('archiveAbsenceReason')(
  function* ({ organizationId, absenceReasonId, actor }: ArchiveAbsenceReasonRequest) {
    const repository = yield* AbsenceReasonRepository
    const reason = yield* repository.findActiveAbsenceReasonById({
      organizationId,
      absenceReasonId,
    })
    const now = yield* DateTime.now
    const archived = yield* Effect.fromResult(AbsenceReason.archive({ reason, actor, now }))
    yield* repository.update({ before: reason, after: archived })
  },
)
```

Here `AbsenceReason` is a module import. The find returns an active reason or a typed failure. The write checks that the decision still applies. The use case needs a repository, and Effect infers that requirement from the body.

**A use case is a computation. A service is a dependency.** Call the function directly. Give something a service identity when callers need to supply an implementation. Let errors and requirements flow through the code. Write down contracts where another implementation or caller relies on them.

## Working in a repository

Read the host's instructions first. Reuse its identity, authorization, tenant scope, IDs, event delivery, and testing tools. Keep existing features working in their current style unless migration is part of the task. Check APIs against the installed Effect 4 source.

Keep domain code pure and safe to share with the browser. Application functions depend on ports. Infrastructure implements them. HTTP handlers, subscribers, and jobs supply dependencies. Follow the host's folder layout and create files as they earn a purpose.

## Read as needed

- [Modeling](model.md) covers values, states, rules, and events.
- [Persistence](repository.md) covers scoped reads, guarded writes, retries, and reliable publication.
- [HTTP and clients](http.md) covers actors, visibility, dependency wiring, errors, and optimistic updates.
- [Testing](testing.md) covers how to check a decision, a workflow, or a boundary.

When reviewing, read the use case aloud. Can you tell what someone wanted, why it might be refused, and what changes if it succeeds?
