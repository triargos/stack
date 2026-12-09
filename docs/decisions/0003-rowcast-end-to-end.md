# 0003 rowcast-end-to-end
Status: passed (all 8 items run green in one Playwright script; the README wiring works as written)
## Claim
One rowcast view with one audience and one optimistic action works end to end over `HttpApi` with SSE, with Drizzle as the store and the `@rowcast/core/effect-ui` adapter in the browser.
## Result
Spike: `spikes/rowcast-end-to-end`. Rerun: `pnpm install && pnpm verify` (Compose project `rowcast-end-to-end`, Postgres 54323; migrate, `tsc`, `scripts/e2e.ts`). 16/16 checks pass on a fresh database, ~45 s. With `SHUTDOWN_GRACE_SECONDS=20` the SIGTERM check fails and the script exits 1, so it can fail.
1. `src/shared/Requests.ts`: one `HttpApiGroup` with `submit`, `start`, `AppSync.endpoint("/sync")`, then `.middleware(Session)` and `.middleware(WriteConfirmationMiddleware.HttpApi)`. Handlers in `src/server/main.ts` write with Drizzle and `AppSync.publish(Requests.changed(...))` inside `db.transaction`. ✓
2. Audience: `SignedInAudience` (`key: {}`, `syncMode: "eager"`, `requires: CurrentUser`); its layer `list`s `[SignedInAudience.make({})]` after reading `CurrentUser`, `refreshOn: []`. ✓
3. Identity: `Session` (`HttpApiMiddleware`, `provides: CurrentUser`) reads `x-user-id`. Missing header: 401 on writes and on `/sync`. The SSE stream gets `CurrentUser` from it. ✓
4. Client (`src/client/sync.ts`): `AppSyncClient.layerHttpApi(Api)` + `SyncRowStore.layerMemory`, `RequestsQuery` (`SyncedQuery.Service`) read in `RequestsPage` (`Html.component`), `SubmitRequest` / `StartRequest` as `Command.Service` whose layer returns `syncClient.action(...)`. ✓
5. Two Chromium contexts (alice, bob), Vite 5302 proxying `/api` and `/sync` to 5303. Submit POST delayed 1.5 s by `page.route`. ✓
   - alice's DOM row states (MutationObserver): `absent → "…" (optimistic, 50 ms) → "alice" (server row, 1.8 s)`. No gap, no duplicate.
   - bob sees the row without reload. bob's `start` reaches alice.
   - A 100-char title fails with `TitleTooLong` (422): the optimistic row shows, then is removed; the alert shows the error; bob never sees it.
6. Two servers (5303, 5304; 5304 is not in the BRIEF) serve the build. `PgSyncWake` on its own `PgClient` with `WAKE_DATABASE_URL` (`127.0.0.1` vs `localhost`). bob's write on 5304 reaches alice on 5303 in 60-120 ms. Control with `SyncWake.layerMemory`: not seen in 4 s. ✓
7. SIGTERM server 5303 with alice's stream open: exits in 2.0 s (`gracefulShutdownTimeout: 2 s`, exit code 130). bob writes through 5304 meanwhile. 5303 restarted: alice catches up 0.8 s later, no reload, earlier rows kept. Default grace measured: 20.0 s. ✓
8. App code 432 lines: shared 67, server 208 (main 170 incl. the 34-line `AppSyncServer` adapter, Db 24, schema 9, migrate 5), client 157 (page 77, sync 70, main 10). Plus 206 lines of test scripts. ✓
## Exact versions
Node 26.12.1, pnpm 12.9.1, effect / @effect/platform-node / @effect/sql-pg 4.2.1, @rowcast/core 0.0.1-beta.0, drizzle-orm / drizzle-kit 1.0.0-rc.6, typescript 7.0.2, vite 8.4.2, playwright 1.65.1 (Chromium), @types/node 26.6.11. Postgres 18.6 (`postgres:18-alpine@sha256:9ba53c7d…085b`).
## Findings
- rowcast's `AppSync.publish` / `handleEndpoint` resolve `SyncStorage`, `SyncWake`, views and audiences at call time, so they leak into handler `R` as `HttpRouter.Request<"Requires", _>` markers that only layers below `HttpRouter.serve` satisfy; a missing one shows only at `Layer.launch`. Spike adapter: `AppSyncServer` (`src/server/main.ts`), a `Context.Service` built once; handlers `yield* AppSyncServer` at build. `publish` is native (`yield* SyncStorage` at build, `recordChanges` per call, `R = never`); `handleEndpoint` still re-provides a captured context (`R = CurrentUser`), because `openSyncStream` is not exported. e2e 16/16; a write that dies after `publish` leaves 0 rows and 0 `sync_row_versions` (captured-context version). Decided (Tim): the fix goes into rowcast as a build-time server service, so the template carries no adapter.
- Shutdown: an SSE stream never ends, so `NodeHttpServer` waits `gracefulShutdownTimeout` (default 20 s) on SIGTERM, then interrupts it. Set a short value (2 s here). It also bounds in-flight writes. `NodeRuntime.runMain` exits with 130 on SIGTERM.
- The client reconnects by itself (1 s exponential, capped at 30 s, jittered) and resumes from its cursors. The memory row store is enough to catch up within one page life.
- Wake: `PgSyncWake.layer.pipe(Layer.provide(PgClient.layer({ url: WAKE_DATABASE_URL })))`. It is a separate client from the one Drizzle and `PgSyncStorage` share. That keeps `LISTEN` on a direct connection when the main URL goes through a pooler. Without it, other processes never see a write.
- Optimistic rows are full row instances (`new RequestRow(...)`). The client makes up the server-owned fields (`creator`, `createdAt`). The client id (`crypto.randomUUID()`) is the row id, so the server row replaces the optimistic one. The template needs the current user on the client to make a realistic optimistic `creator`.
- An empty-key audience gives the query `args: () => ({})`.
- The `Session` middleware is not `requiredForClient`: the browser context sends the header (a cookie in the real app). If it were, `SyncClient.layerHttpApi` builds its own `HttpApiClient` and would need that client layer too (not verified).
- Typing: write the middleware body with `Effect.gen` (the `Effect.flatMap` version does not infer its error union). DB errors are both `EffectDrizzleQueryError` and `SqlError` (from `db.transaction`): `Effect.catchTag([...], Effect.die)`. Use `Effect.service(Db)`; `Db.asEffect` does not exist.
- Vite 8's proxy passes the SSE stream through unbuffered. In production `HttpStaticServer.layer({ spa: true })` sits next to the API, as in 0002.
- Issue writes from a component that outlives the form (rowcast README). Here the page runs both commands.
## Not verified
- IndexedDB row store, `SyncLeader` across tabs, `SyncMaintenance`, events with `changedOn`/`refreshOn`, on-demand audiences.
- Real auth (cookies, Authentik), a `requiredForClient` session middleware with `layerHttpApi`.
- A connection pooler between server and Postgres; `NOTIFY` failure and `LISTEN` reconnect paths.
- Closing SSE streams at once on SIGTERM while still draining writes. Retry semantics of `SyncStorageError` after commit.
- Load, many clients, large pages.
