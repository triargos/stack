# 06-web

Status: done. `pnpm verify` passes all 10 scenarios on Linux x64, with Docker 29 and no IPv6. Not run on macOS or in CI.

## What exists now

- `catalog/blocks/web`: the target `web` (`apps/web`, `effect/ui`, Vite) with `ApiClient`, which is `HttpApiClient.make(Api)`. Its internal module `web-server` adds one Layer, `Web`, to the server's `Routes`: `HttpStaticServer.layer` on `apps/web/dist`. In production one process serves both.
- `catalog/blocks/notes-page`: the demo, a page at `/notes` that lists and creates notes, with its test. It requires `example`.
- `Api` has `.prefix("/api")`: `/api/health`, `/api/notes`. Every other path is a page.
- The server's `main.ts` has a `Routes` Layer, which blocks merge into.
- `pnpm dev`: Caddy sends `/api/*` to the server and the rest to Vite when `apps/web` exists. Without it, the server gets everything.
- Generated root: `pnpm build`. The documented `create` uses `--target web/`, which brings the server along.
- Verify: scenarios `web`, `notes-page`, `add-notes-page`, `dev-web`, and `scripts/verify/browser.ts` (Playwright 1.63.0). `base` also checks that a Node import in `packages/contract` fails the typecheck.

## How to rerun the proof

- `pnpm install && pnpm exec playwright install chromium`, then `pnpm lint && pnpm format:check && pnpm typecheck && pnpm verify`. Result: `PASS all 10 scenarios`, about 3 minutes.
- `dev-web` runs `pnpm dev`, opens `https://<branch>.<app>.localhost/notes` in Chromium, is refused an empty note, creates one, and sees it listed, also after a reload.
- By hand, not in verify: under `pnpm dev`, an edit of `notes-page.ts` showed in the open page without a manual reload, over Vite's WebSocket through Caddy. Ctrl-C and `pnpm dev stop` left no Vite or server process.

## Decisions

- **`/api` for the whole `Api`**. Pages and endpoints share one origin, and both wanted `/notes`. Turned down: different page names, which leaves the clash for the next aggregate.
- **Caddy splits the host in dev**. Turned down: Vite in front, proxying `/api` (loses Caddy's retry while the server restarts); Vite inside the server (a dev branch in `main.ts`); `vite build --watch` (no live reload).
- **"`apps/web` exists" decides in `dev/`**. Turned down: a structured edit in `dev/start.ts`.
- **A page is two structured edits**: a field of `Route.union` in `routes.ts` and of `AppRoute.match` in `app.ts`. The typecheck fails when the case is missing, but not when only the route is. The auth block can add login and consent pages this way.
- **`cache-control: no-cache`** for the built files, so a deploy never leaves an old `index.html`. The cost is a revalidation per file.
- **Chromium trusts the proxy by its intermediate's key** (`--ignore-certificate-errors-spki-list`), for that browser only. Turned down: ignoring all certificate errors; writing the CA into the user's NSS store.
- **Left out**: `@effect/ui-devtools` (hot redraw that keeps state). Its port 4774 is fixed, so two checkouts would clash.

## Findings

- `proxy.linux.yaml` bound `[::1]` always, and Caddy refused to start on a host without IPv6. `dev/compose.ts` now binds it only when the host has it.
- The Chromium flag matches keys in the chain the server sends. Caddy does not send its root, so the root's key gave `ERR_CERT_AUTHORITY_INVALID`.
- `packages/contract` was already browser-safe: nothing had to move. The client is 425 kB, 148 kB gzipped.
- Pulling the pinned Postgres image from `public.ecr.aws` without a login once failed with `Data limit exceeded`; a retry worked.
- Server paths outside `/api` (`/.well-known/*`, `/mcp`) work in production, but in dev they would reach Vite. The auth or MCP block has to add them to `site` in `dev/proxy.ts`.

- With `web`, a browser that navigates to an unknown `/api` path gets the web app with status 200, because the SPA fallback answers any request that accepts HTML. A client that accepts JSON gets 404.

## Not verified

- macOS, and Linux with IPv6, for the changed proxy bind.
- The new Chromium steps in `.github/workflows/ci.yml` and `scripts/verify-linux.sh`: neither was run.
- Browsers other than Chromium.
