---
name: effect-ddd
description: How we design and build Effect 4 features — use cases, aggregates, states, commands, rules, actors, views, repositories, HTTP, tests. Use when designing, writing, or reviewing Effect TypeScript code.
---

# Effect DDD

The architecture for Effect 4 features, and how we design them together. Examples use one module, `absence` (draft → active → archived; a withdrawn draft is discarded), in an organization-scoped system with permission keys. The core type, tenant, and access mechanism are examples: map them to the host's (the repository `AGENTS.md` names them) and leave out what the host doesn't have.

## Use cases first

Modeling the use cases is the core that makes everything else work. Analyze each one in domain language, who wants to do what, together with the user: they know the domain and have the say. Shape every other component after the answers. With clean use cases the code is mechanical: easy to read, and every line traces back to a use case. A vague or merged one spreads into every layer as flags, branches, and generic updates.

Each question about a use case has a domain answer, and one component it lands in:

| Question | Domain answer | Lands in |
|---|---|---|
| Who wants to do what? | intent: "a member archives an absence whose period has ended" | use case, service, command: `ArchiveAbsenceService`, `ArchiveAbsenceCommand` |
| What does the domain decide on? | the unit a decision falls on: "each absence is reported, corrected, withdrawn on its own" | the core type and its states: `ReportedAbsence` ([model.md](model.md)) |
| In which states may it happen? | constraint: "only an active absence" | the command's `from`, checked by `Absence.narrow`: `.on([ActiveAbsence], ArchiveAbsenceCommand, …)` |
| Who may do it? | constraint: "the creator; with permission, anyone" | actor flag, who-acts rule: `mayEditOthersAbsences` |
| What else must hold? (time, values) | constraint: "the period has ended" | rule, value constructor: `cannotArchiveWhileOngoingRule`, `createPeriod` |
| What must we load to check it? | a fact a constraint names: "the assignee is a member" | required command field: `assigneeIsOrganizationMember` |
| What can go wrong? | each refusal: "still ongoing", "still a draft" | typed domain error in the command's `rejects` or a state's refusal, HTTP status: `AbsenceOngoingError`, `AbsenceStillDraftError`, 409 |
| What is true afterwards? | outcome: "the absence is archived" | event and its fields: `AbsenceArchivedEvent` |
| Who sees the result? | "involved members; with permission, everyone" | view, visibility rule: `AbsenceView`, `absenceVisibilityFromReader` |

Answer the domain column first, with the user, before any type name; it holds in any codebase. The last column is this architecture's; map it to the host's components.

## Deciding rules

1. **The domain is pure**: the aggregate (states, commands, events), rules, errors. No services, no I/O, no transport.
2. **One schema per state.** A command's `from` lists the states that accept it, so a wrong state doesn't compile.
3. **A command is one `.on` in the aggregate** (`.create` when it brings the core type into being): `decide` returns `Result<Event, …errors>` purely, `evolve` applies the event to the state ([model.md](model.md)). A use case only loads, decides, evolves, saves, and publishes the event. The repository stores the evolved state and never sees an event ([repository.md](repository.md)).
4. **With permissions, each is a flag on the actor.** A rule in the decide reads the flag and fails with the module's `<Type>ForbiddenError`, also when the flag decides alone (`onlyPermittedCanShareRule`): every caller of the domain, the web's optimistic update included, is refused the same way. The use case holds no permission check; a gate before the find would also turn "creator OR permitted" into "creator AND permitted". A read rule filters by visibility; it never rejects. Without an access model there is no actor until a rule or a reader of the event needs the user ([access.md](access.md)).
5. **The domain stays truthful.** A concurrent change is retried in the use case: every caller wants the retry. Idempotency ("already done" means success) is softened at the HTTP edge with `catchTag`: only an HTTP retry means that; another caller needs the refusal.
6. **Decode at every edge**, with no branching or `Effect.die` before the decode.
7. **A client-actionable failure is a typed error**; corrupt data and infrastructure failures die.
8. **With tenants, scope is checked once at the edge** and enforced by the repository's and views' `where`; the domain never sees it.
9. **Leave out what the host repository solves**: event delivery, outbox, scaling.

## Conventions

- When two modules solve the same thing differently, this skill decides which one drifted: align that one to it, never the newer module to the older.
- Invent nothing the rule doesn't need: no wrapper types, helper abstractions, or combinators beyond the three `lib/` helpers this skill's registry holds (`Aggregate`, `checkRules`, `matchTag`); helpers the host owns (ids, row mapping, transactions) stay the host's. When a name or type has no truthful home, reshape the design instead.
- Copy the example's shape, never its weight. `absence` has tenants, creators, related users, and five flags; a host with one boolean role has none of that. Each part arrives with the first reader that needs it, and a part nothing reads today is left out:

  | Part | Exists once |
  |---|---|
  | actor flag | a rule reads it, and two actors the host can build differ on it; flags that always agree are one flag |
  | second actor type in a module | a core type's flags differ from the module's other core types' |
  | `checkRules` call | a decide has two rules; one rule is called directly ([rules.md](rules.md)) |
  | `Result.gen` in a decide | the decide has a rule or a value constructor; without, it returns the event |
  | visibility | two readers see different rows ([access.md](access.md)) |
  | `actor`, `actorId` | a rule or a reader of the event needs the user ([access.md](access.md)) |
- States, commands and events are `Schema.Opaque` over `Schema.TaggedStruct`, which only names the type ([model.md](model.md#the-aggregate)); other data is `Schema.Struct` plus `type X = typeof X.Type`. Values are plain objects and can be spread. Errors are the only classes with instances. No `Schema.Class` for data: encoding checks the instance, so a spread copy fails with `InvalidType`.
- Every function signature writes out its errors; never hide them behind a union alias. A command declares its errors in `rejects`, and `.build()` checks them against its decide.
- An error is an `Effect`: return or `yield*` `new X(…)`, never `Effect.fail(new X(…))`. Domain code returns a `Result`, so it uses `Result.fail(new X(…))`.
- Branch on a tag with `Match.valueTags` (exhaustive); never `_tag ===` or ternary chains.
- When the result type must follow the input's tag, use `matchTag` ([http.md](http.md), the HTTP error mapper). `Match` returns the union of all branches, which a generic signature only accepts with a cast. Never hand-write the mapped type or cast.
- Make illegal states unrepresentable; make illegal calls die. A state the types allow but the domain doesn't is a wrong state design: two writes with the states each needs, over one `save` of two `Option`s that also allows nothing-to-nothing ([repository.md](repository.md)). A call only a bug can make, that no plain type removes, earns one `Effect.die`: never overloads, a conditional type, or a cast.
- Time is `DateTime.Utc` everywhere except at the storage adapter ([model.md](model.md)).
- A port is a `Context.Service` in the module that owns it; ports owned elsewhere sit in `shared/`. Ids are imported from the module that owns them, never copied into `shared/`: an id is a stable branded value, and a second path to it only drifts.
- Spans: `Effect.fn("ArchiveAbsenceService.archiveAbsence")` on every service method. The span records a domain error with full context before the edge maps it.

## Helpers

`aggregate`, `check-rules` and `match-tag` come from this skill's registry, github.com/timzolleis/effect-ddd, one item each. `<runner> shadcn@latest add timzolleis/effect-ddd/<item>#<tag>` writes `src/lib/<item>.ts`; add `--overwrite` to update. A change to a helper goes to that repository, never into the copy. The page that uses a helper states its surface.

## Layout

```text
lib/          cross-module helpers
shared/       ports owned by other modules
absence/      one folder per layer: domain/, application/, view/, infrastructure/, http/
```

A module is one core type: its id, aggregate, rules, errors, and repository. A second core type with its own id and events (a membership inside an organization) is its own module, even when it exists only inside the first; what crosses between them is an event and its subscriber, never a second write in the first's repository. A host with several bounded contexts nests modules under their context (`administration/absence/`), names the contexts and their dependencies in its `CONTEXT.md`, and lets a context reach another only through a port in its own `shared/`.

Imports point inward. `domain/` imports only `domain/`, `lib/` and `shared/`; `application/` and `view/` import those too, never each other. `infrastructure/` imports any layer but `http/`, and `http/` imports any layer. Only the host's wiring imports `http/`. A module's `domain/`, `application/` and `view/` reach another module only through a port in `shared/`, or another module's id. Its `http/` is the edge that composes use cases, so it may also import another module's port from that module's `domain/` directly (`pass/http` calls `invitation/domain/invitation-service.ts`): the port has one home, the module that owns and implements it.

Every component carries Effect's live variant: `layerNoDeps` holds the logic and needs its ports; `layer` is `layerNoDeps.pipe(Layer.provide(…))` with the module's default adapters, so the host composes almost nothing. That `Layer.provide` line is the one place `application/` and `view/` may import `infrastructure/`; everything above it sees only ports, and tests build from `layerNoDeps` with fakes.

## Call trees

A **call tree** is the format for a call path, in discussion and in a PR. Archiving an absence passes every layer once:

```text
AbsenceController.archiveAbsence({ params })
├─ absenceActorFromPermissions({ userId, organizationId, permissions, relatedUserIds })
├─ ArchiveAbsenceService.archiveAbsence({ organizationId, actor, absenceId })
│  ├─ AbsenceRepository.findAbsenceById(…): Effect<AbsenceState, AbsenceNotFoundError>
│  ├─ Absence.narrow(ArchiveAbsenceCommand, absence)
│  ├─ Absence.decide({ absence, command: ArchiveAbsenceCommand.make({ actor }), now })
│  │  └─ checkRules([onlyCreatorOrPermittedCanEditRule, cannotArchiveWhileOngoingRule], { absence, actor: command.actor, now })
│  ├─ Absence.evolve({ absence, event })
│  ├─ AbsenceRepository.updateAbsence({ before, after })
│  └─ DomainEvents.publishDomainEvent(event)
├─ AbsenceViews.getAbsenceById({ organizationId, visibility, absenceId })
└─ any domain error → absenceHttpErrorFromAbsenceError(error)
```

- Each call is `Owner.method(args)` with the codebase's identifiers, so each line greps to its definition. Calls to module code carry their return type after `:` (`Effect<A, E>`, `Result<A, E>`, or a bare type), on the next line when long.
- `→` marks a branch or an outcome; the branch's calls go under it.
- A proposed change is a ```` ```diff ```` block of only the subtree that changes, `-` removed, `+` added.

## Read next

| Situation | Read |
|---|---|
| Cutting use cases; writing a command or a service | [use-cases.md](use-cases.md) |
| Adding an id, state, command, value object, event, or domain error; anything with time | [model.md](model.md) |
| Adding a rule, or deciding where a constraint lives | [rules.md](rules.md) |
| Permissions, the actor, who sees what, tenant scope | [access.md](access.md) |
| Loading state for a command, saving the evolved state, or making an event atomic with its write | [repository.md](repository.md) |
| A read for a client: a get, a list, a filter | [views.md](views.md) |
| An endpoint, middleware, HTTP error, controller, or retry | [http.md](http.md) |
| Web code that shows, edits, or checks domain values | [client.md](client.md) |
| Naming anything | [naming.md](naming.md) |
| Writing, keeping, or judging a test | [testing.md](testing.md) |

## Effect APIs

Effect 4 only; Effect 3 APIs and memory are not sources. The source of truth is the installed `effect` 4 package, and its repository checkout when present (`~/.local/share/effect-repos/effect-v4`: start at `LLMS.md` and `ai-docs/src`; Schema in `packages/effect/SCHEMA.md`, HttpApi in `HTTPAPI.md`).
