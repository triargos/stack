# HTTP and clients

## From request to decision

Decode the request with the endpoint schemas. Use the host's middleware to authenticate the caller and verify membership in the requested organization. Take identity and scope from that verified context. Never trust actor flags from a payload.

Translate scoped permissions and relationships into the few facts a decision reads. For example, an edit rule can allow the creator **or** someone with `mayEditOthersAbsences`. An early permission gate would lock out the creator. Keep the whole decision together in the domain.

For reads, derive visibility from the reader and apply it in the query before pagination or counting. Apply the same restriction to detail lookups and reads after a write. An invisible record looks missing. When everyone in the organization sees the same rows, organization scope is enough.

## Wire once

A use case reads its repository with `yield* AbsenceReasonRepository`. For a job or test, supply the layer around the program.

```ts
archiveAbsenceReason(request).pipe(Effect.provide(RepositoryLive))
```

With Effect 4's HTTP API, dependencies acquired while building a group and dependencies required by a running handler have different types. One way to share the adapter is to acquire it when building the group, then supply that instance to the use case.

```ts
// Example group with one endpoint that returns no content.
const Controller = HttpApiBuilder.group(
  Api,
  'absenceReasons',
  Effect.fnUntraced(function* (handlers) {
    const repository = yield* AbsenceReasonRepository

    return handlers.handle('archiveAbsenceReason', ({ params }) =>
      Effect.gen(function* () {
        const { organizationId, actor } = yield* loadAbsenceReasonActor
        yield* archiveAbsenceReason({
          organizationId,
          absenceReasonId: params.absenceReasonId,
          actor,
        }).pipe(Effect.provideService(AbsenceReasonRepository, repository))
      }).pipe(Effect.mapError(absenceReasonHttpErrorFromAbsenceReasonError)),
    )
  }),
).pipe(Layer.provide(RepositoryLive))
```

Here `loadAbsenceReasonActor` is an effect reading the current request. Run it inside the handler. Sharing the repository is safe when every operation takes its own scope. Capturing a user's actor at group construction would share identity across requests.

If the host already supplies request dependencies through its router, use that wiring. A plain `Layer.provide` on a group satisfies construction dependencies. A handler's remaining requirements appear as `HttpRouter.Request` requirements.

## Back to the client

Map actionable errors to the endpoint's declared HTTP errors. Match tags exhaustively. Use the host's `matchTag` when a generic mapper must preserve the relationship between input and output tags. Keep internal diagnostics out of the response.

Share browser-safe schemas, limits, and pure decisions. Decode raw form values once into domain values and translate issues in the UI. Keep database adapters and application workflows on the server.

For an optimistic update, run the same decision if the client has the facts. Otherwise wait for the server. Always recheck on the server, reconcile with the authoritative view, and roll back a refusal.
