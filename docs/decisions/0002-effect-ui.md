# 0002 effect-ui
Status: passed (all 8 items run green; one doc claim about `exactOptionalPropertyTypes` did not reproduce)
## Claim
`effect/ui` inside `effect@4.2.1` (no `@effect/ui` snapshot) is enough for the template frontend, and the `@effect/ui-devtools` MCP server is reachable by a local agent.
## Result
Spike: `spikes/effect-ui`. Rerun everything: `pnpm install && pnpm check` (typecheck, vitest, dev check, prod check, tsconfig check). Ports: Vite 5202, API 5203, DevTools MCP 5204.
1. Component: `src/client/pages/NotesIndex.ts`. Model, `UiSchema.TaggedEnum` messages, `update` record, `Html.component`. ✓
2. Router: `Route.union` with `/` and `/notes/:id`, `BrowserRouter.layer`, `Router.subscription` in `App.ts`. Deep link, link click and back all checked in Chromium. ✓
3. `UiHttpApi.QueryService` (`ListNotes`, `GetNote`) and `UiHttpApi.CommandService` (`CreateNote`, `invalidates: [ListNotes]`) over `HttpApiClient.make(Api)`. The create writes to the server and the list refetches. A typed `NoteNotFound` (404) reaches the view. ✓
4. Kit: `Dialog` + `Button` from `effect/ui/kit` hold the add form. ✓
5. `test/NotesIndex.test.ts`: two `Story` tests and one `HtmlPlay` test on `TestHost`, run by vitest under Node with no DOM library. I broke the Play's assertion on purpose and the test failed. ✓
6. `scripts/dev-check.ts` starts Vite with `DevToolsVite.plugin({ port: 5204, dispatch: true })`, drives the app with Playwright, then connects `@modelcontextprotocol/sdk` over Streamable HTTP. It lists 16 tools, `list_sessions` shows a connected session, and `list_entries` returns the log (`SubmittedAddForm`, `CommandStarted spike/CreateNote`, `ChangedRoute`). `dispatch` opens the dialog in the live page, and `get_state` shows `dialogOpen: true`. ✓
7. `scripts/prod-check.ts`: `vite build`, then `NODE_ENV=production node src/server/main.ts` (one process). That process serves `HttpApiBuilder.layer(Api)` merged with `HttpStaticServer.layer({ root: dist, spa: true })`. `/notes/welcome` returns `index.html`; the JS asset, the API JSON and the API 404 are served correctly; a missing asset returns 404. The deep link renders in Chromium. ✓
8. `scripts/tsconfig-check.ts` type-checks the app and a copy of effect's 80 `effect/ui` doc example files with flags turned off (error counts, app / docs): strict off 3 / 26, strictNullChecks off 2 / 53, strictFunctionTypes off 4 / 40, exactOptionalPropertyTypes off 0 / 0. ✓
## Exact versions
Node 26.12.1, pnpm 12.9.1, effect 4.2.1, @effect/platform-node 4.2.1, @effect/ui-devtools 4.2.1, @effect/vitest 4.2.1, typescript 7.0.2, vite 8.4.2, vitest 5.1.2, playwright 1.65.1, @modelcontextprotocol/sdk 1.32.2, @types/node 26.6.11.
## Findings
- No snapshot package needed: `effect/ui`, `effect/ui/html`, `effect/ui/kit`, `effect/ui/testing` and `effect/ui/html/testing` ship in `effect@4.2.1`. Every module is `@stability experimental`.
- Use `UiHttpApi.QueryService` / `CommandService` (new in 4.2.1). They derive args, success and error from the `HttpApi` endpoint. Hand-written `Query.Service` wrappers are not needed. `staleTime` is required, and leaving it out gives a misleading type error on `args`. Wrap the client in a `Context.Service` (`ApiClient`) with `HttpApiClient.make(Api)`. Relative URLs work in the browser with `FetchHttpClient.layer`.
- A component with no messages still needs `model: Schema.Struct({})`, `message: Schema.Never`, `init` and `update`.
- Pages provide their own domain Layers (`Component.provide`). The entry module provides only `BrowserRouter.layer` and `FetchHttpClient.layer`. Tests use `...NoDeps` plus fakes made with `X.toLayer(...)`.
- Prod serving: `HttpStaticServer.layer({ root, spa: true })` on the same `HttpRouter` as the API. The SPA fallback applies only to extensionless paths with `Accept: text/html`, so API 404s and missing assets stay 404.
- Dev: Vite proxies `/api` to the API process. In production there is one process.
- tsconfig: `strict` is required. The docs also require `exactOptionalPropertyTypes`. Turning it off broke nothing here, but keep it on as the docs say. Running `.ts` directly on Node needs `allowImportingTsExtensions`, `verbatimModuleSyntax` and `erasableSyntaxOnly`. Add `DOM` to `lib`.
- MCP config for an agent (`.mcp.json` in the spike): `{"mcpServers":{"effect-ui":{"type":"http","url":"http://127.0.0.1:5204/mcp"}}}`. The default port is 4774; the template should set `port` in `DevToolsVite.plugin`. The server listens on loopback only, has no token, and refuses requests with an `Origin` header. `dispatch` is off unless `dispatch: true`.
- Each page load is a new DevTools session, and tools default to the newest connected one. Agents should call `list_sessions` first after a reload.
- The DevTools plugin runs only in `vite dev`. The build contains no devtools code. The bundle is 451 kB (156 kB gzip) for this small app.
- Vite 8 refuses a second dev server for the same project (`vite:command-lock`). Scripts must stop a stray `vite` first.
- pnpm 12 added `minimumReleaseAgeExclude: [vite@8.4.2]` to `pnpm-workspace.yaml`, because vite 8.4.2 is newer than the release-age policy allows.
## Not verified
- A real agent CLI (Claude Code, Codex) loading `.mcp.json`. Only the MCP SDK client was tested.
- WebMCP in-page tools, Time travel and the overlay UI (no screenshots taken).
- Server rendering and hydration (`HtmlServer*`), and Vite HMR / hot component edits.
- The exact case behind the docs' `exactOptionalPropertyTypes` warning, which did not reproduce.
- Bundle size with a realistic page count, and code splitting.
