# Naming

Beyond general naming, Effect features name each part by its role:

- Editing an entity's own content is `update<Type>` (`updateAbsenceReason`); no synonym (`revise`, `relabel`). Intent names are for changes with their own rules ([use-cases.md](use-cases.md)).
- A state says the fact its find checked (`ActiveAbsence`), not what you may do with it (`ArchivableAbsence`).
- Prefix a concept by its variant only where the variants' fields differ (`SchoolSubmission` / `GroupSubmission`); shared ids stay unprefixed (`SubmissionId`).
- An error is `<Thing><Kind>Error`: the thing first, then a kind from the table below. A business rule that fits no kind names the rule in domain words (`AbsenceOngoingError`, `AbsenceEditWindowClosedError`). What exactly failed (the field, the bound, the reason) is a field, never a word in the name: `GuardianLimitExceededError { limit, guardians }`, not `MoreThanTwoGuardiansError`.

| Thing | Pattern | Example |
|---|---|---|
| State | `<Phase><Type>` | `DraftAbsence` |
| States a command accepts | the fact they share; what they allow only when no fact names them | `EditableAbsence` (draft or active) |
| Aggregate | the core type | `Absence` |
| Every state of the type | `<Type>State` | `AbsenceState` |
| The normal case of the type | the plain name; a word only on the exception, never a filler (`Live…`, `Existing…`) | `Template`, `DeletedTemplate`; `findTemplateById`, `findDeletedTemplateById` |
| Command | `<Verb><Type>Command` | `ArchiveAbsenceCommand`, `DraftAbsenceCommand` |
| Single rule | the rule as a sentence + `Rule`, without the subject (the file names it); "Permitted" = the actor holds the flag | `cannotArchiveWhileOngoingRule`, `onlyPermittedCanCreateRule`; not `mayCreateRule`, `uniqueNameRule` |
| Event | `<Type><PastTense>Event` | `AbsenceArchivedEvent` |
| Domain error, missing | `<Thing>NotFoundError` | `AbsenceNotFoundError` |
| Domain error, clash | `<Thing>AlreadyExistsError`, in the store or the same input | `AbsenceReasonAlreadyExistsError { name }` |
| Domain error, bad value | `<Thing>InvalidError { reason }` | `AbsencePeriodInvalidError { reason: "EndsBeforeStart" }` |
| Domain error, over a bound | `<Thing>LimitExceededError { limit }` | `GuardianLimitExceededError { limit, guardians }` |
| Domain error, overlap | `<Things>OverlapError { first, second }` | `AbsencesOverlapError` |
| Domain error, stale write | `<Type>ChangedConcurrentlyError` | `AbsenceChangedConcurrentlyError` |
| Domain error, nothing to do | `<Type>UnchangedError` | `AbsenceUnchangedError` |
| Domain error, actor lacks a flag | `<Type>ForbiddenError { action }` | `AbsenceForbiddenError { action: "edit" }` |
| Domain error, state refusal | `<Type>Still<State>Error` (not yet), `<Type>Already<State>Error` (past it) | `AbsenceStillDraftError` |
| HTTP error | domain error name + `Http` | `AbsenceStillDraftHttpError` |
| Actor, flag | `<Type>Actor`, `may<Verb>…` | `AbsenceActor`, `mayEditOthersAbsences` |
| Repository find | `find<Type>ById` (every state); across records `find<Type>By<Key>` | `findAbsenceById`, `findAbsenceReasonByName` |
| Equality of a value | `<Type><Field>Equivalence` | `AbsenceReasonNameEquivalence` |
| View read | `get…` / `list…` | `getAbsenceById`, `listAbsences` |
| Use case, its input | `<Verb><Type>Service`, `<Verb><Type>Request` | `ArchiveAbsenceService`, `ArchiveAbsenceRequest` |
| Translation | `<output>From<input>` | `absenceActorFromPermissions`, `absenceHttpErrorFromAbsenceError` |
| Permission key | the host's format | `absences:update` |
