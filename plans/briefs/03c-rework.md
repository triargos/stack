# Step 3, second rework (same branch, append to `plans/results/03-drizzle-example.md`)

Tim settled the package responsibilities. Apply them; nothing else changes.

| Package | Responsibility | Imports |
|---|---|---|
| `packages/domain` | per module: aggregate, rules, errors, the repository port. Pure. | nothing |
| `packages/db` | the `Db` service, table definitions, migrations | nothing |
| `packages/contract` | everything a client sees: the `HttpApi` (endpoints, payloads, HTTP errors), the view schemas, the identity middleware with `CurrentUser`. The web app builds its client from this package alone, so it holds no server-only code. | domain |
| `packages/modules` (was `application`) | per module, the skill's folders: `application/` (use cases), `view/` (views port), `infrastructure/` (Drizzle adapters) | domain, contract, db |
| `apps/server` | controllers, error mapping, identity adapter, wiring | all |

1. Rename `packages/application` to `packages/modules` (`@repo/modules`), everywhere: catalog definitions and module ids, templates, lint globs, verify expectations, `AGENTS.md`, README, `plans/template.md`.
2. A response has its own shape. `NoteView` is a schema in `packages/contract` (its own struct, not the domain's `Note`, even where the fields repeat). It is the API response of both endpoints and the return type of the `NoteViews` port; the Drizzle views adapter maps rows to it. The domain's `Note` no longer appears in `contract`.
3. `noteHttpErrorFromNoteError` moves to the server, next to the controller. `contract` keeps only the HTTP error schemas.
4. `CurrentUser` and `IdentityMiddleware` stay in `contract`.
5. Check that `contract` imports nothing a browser cannot run, and say in the result what it does import.

Proof: `pnpm verify` green with the same four scenarios, no new rejection checks. Append a "Second rework" section to the result file, small commits, no push, then notify as before.
