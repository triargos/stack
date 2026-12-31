# {{stack:projectName}}

An Effect 4 monorepo. Design and build features with the effect-ddd skill in `.agents/skills/effect-ddd/` (`.claude/skills` links to it; `skills-lock.json` pins its commit).

## Commands

- `pnpm dev`: starts the machine's PostgreSQL and HTTPS proxy with Docker Compose, creates and migrates this checkout's database, and runs the server and, when there is an `apps/web`, Vite in watch mode at `https://<branch>.<app>.localhost` (`https://<app>.localhost` on `main`). Run it in the background and wait for the line `<app> answers at <url>`. Ctrl-C or `pnpm dev stop` stops them; the services keep running. It needs Docker with Compose v2.24 or newer, port 443 free or held by the machine's dev proxy, and no `.env` file. `dev/README.md` has the details.
- `pnpm dev run <command…>`: runs a command with the app's environment (`APP_ENVIRONMENT`, `DATABASE_URL`, `BASE_URL`, `NODE_EXTRA_CA_CERTS`, and `apps/server/.env.example`); `pnpm dev` need not run. Tests that use the database run as `pnpm dev run pnpm test`.
- `pnpm dev psql`: opens psql on the app's database; its arguments pass to psql (`pnpm dev psql -c '\dt'`). `pnpm dev migrate` applies pending migrations; `pnpm dev reset` replaces the database with an empty one and migrates it.
- `pnpm dev down`: removes this checkout's database and route. Stop `pnpm dev` first. `pnpm dev describe` lists every dev command.
- `pnpm dev proxy trust`: once per machine, so browsers trust the HTTPS URL (macOS keychain).
- `pnpm check`: format check and lint (Vite+, with the Effect rules), then typecheck. No tests.
- `pnpm format`, `pnpm lint`, `pnpm typecheck` run one of those; `pnpm integrity` fails a branch that weakens the checks.
- `pnpm test`: vitest in every package.
- `pnpm build`: writes the web app to `apps/web/dist`, which `pnpm start` serves.
- `pnpm db:generate`: writes a migration from the `packages/db/src/*-table.ts` files. `pnpm dev` applies it.

## Hooks

- After every edit, Claude Code and Pi run `pnpm format`; read the file again before the next edit.
- Before the agent stops, they run `pnpm check` and hand back what fails.
- Claude Code runs them from `.claude/settings.json`; Pi from `.pi/extensions/lint.ts`, only once the project is trusted (`/trust`). Without hooks, run `pnpm check` before you finish.

## Where the skill's folders live here

| Package             | Holds                                                                                                                                                                                                                                                                                                            | Imports                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `packages/domain`   | per module: aggregate, rules, errors, and the repository port (`<module>/<module>-repository.ts`). Pure.                                                                                                                                                                                                         | nothing                   |
| `packages/db`       | the `Db` service, table definitions (`src/<module>-table.ts`), migrations, the migrate entrypoint                                                                                                                                                                                                                | nothing                   |
| `packages/contract` | everything a client sees, the skill's `http/` API side: `<module>-api.ts` (endpoints, payloads), `<module>-http-errors.ts`, the view schemas (`<module>-view.ts`), `Api`, and the identity middleware with `CurrentUser`. The web app builds its client from this package alone, so it holds no server-only code | domain                    |
| `packages/modules`  | per module, the skill's folders: `application/` (use cases), `view/` (views port), `infrastructure/` (Drizzle adapters)                                                                                                                                                                                          | domain, contract, db      |
| `apps/server`       | the skill's `http/` controllers with their error mapping (`<module>/<module>-controller.ts`), the identity adapter, and the wiring in `src/main.ts`                                                                                                                                                              | domain, contract, modules |

Only `packages/db` and `packages/modules/src/<module>/infrastructure/` may import `drizzle-orm` or `@repo/db/*`; lint enforces it.

Persistence is Drizzle where the skill's pages use `SqlClient`, so an adapter is `DrizzleNoteRepositoryLayer`. When the `example` block is installed, the `note` module is the reference slice.

## Tests

Tests live in each package's `test/`. An adapter's test imports its layer from `packages/modules`, which already includes the database, and runs as `pnpm dev run pnpm test`. It keeps the rows it writes, so give them fresh IDs and assert only on those.

## Web

The API is under `/api`; every other path belongs to `apps/web`, when the `web` block is installed. It is an `effect/ui` app that imports only `packages/contract`. `effect/ui` is newer than your training: read its guides in `apps/web/node_modules/effect/ai-docs/src/90_ui/` (start with `01_basics/LLMS.md`).

To add a page, write `apps/web/src/pages/<name>-page.ts`, give it a route in `src/routes.ts` and a case in the `AppRoute.match` of `src/app.ts`. Its queries and commands come from the endpoints, through `UiHttpApi` and `ApiClient` (`src/api-client.ts`). When the `notes-page` block is installed, `src/pages/notes-page.ts` and its test are the reference.

With the `ui` block, build pages from the shadcn-effect components in `src/components/ui/` and Tailwind classes, with the theme's colors (`bg-card`, `text-muted-foreground`) instead of fixed ones.

- Add a missing component with `pnpm --filter ./apps/web ui:add @shadcn-effect/<name>`; https://www.shadcn-effect.com/llms.txt lists them. Then set `effect` in `apps/web/package.json` back to the exact version: the CLI writes a range.
- `src/style.css` gives every page its width, padding and `h1`; a page only lays out what is inside: `gap-2` within a group, `gap-4` between fields, `gap-6` between sections.
- Open a page with its `h1` and one muted line. Draw lists and settings as rows with a thin line between them (`divide-y border-y`), a row's action on the right, not as boxes in boxes.
- A thin border sets things apart. Only buttons, which have theirs, and what floats over the page (`shadow-panel ring-1 ring-foreground/8`) have a shadow.
- Movement comes from `src/motion.css`: the parts of a page arrive by themselves, `stagger` does it for a list's children, `just-added` for a new row, `unfold` for what opens. Set `aria-busy` on a button while its command runs, and it shows a ring.
- Draw a form field with `FieldPrimitive`, as the pages do: it ties the label and the error to the input. When a step replaces the focused element, focus the next input with `HtmlCommand.focus`.
- Each file's comments show how to use its component. Import it as `../components/ui/button.ts`.
- Lint and format skip these files, and nobody edits them: `ui:add` stops at an edited one, with the rest not added. Change how they look in `src/style.css`, as its last rules do, or with a `class`.

## HTTP errors

A service fails with domain errors, which know nothing of HTTP. Only the edge names an `…HttpError` and its status: a controller, or the layer of an AuthKit method or policy. It turns each one over with `catchTag`:

```ts
useCode(email, code).pipe(
  Effect.catchTag("TwoFactorCodeInvalidError", () => TwoFactorCodeInvalidHttpError.make({})),
)
```

People read the `message` of an `…HttpError`. It says what happened, what that means for them, and what to do next, and the page has to offer that next step:

> This login has expired and cannot be used to proceed. Please start again.

A page shows it with `getErrorMessage` (`apps/web/src/error-message.ts`), which also has a text for a server that fails or cannot be reached.

## Database errors

Queries on `Db` fail with tagged errors that name the table's constraints. In a repository, turn the violations a caller can act on into domain errors with `catchConstraints`; every other database error dies:

```ts
const insertUser = Effect.fn("DrizzleUserRepository.insertUser")(function* ({ after }: InsertUserInput) {
  yield* db
    .insert(userTable)
    .values(userRowFromUser(after))
    .pipe(catchConstraints({ user_email_key: () => EmailTakenError.make({ email: after.email }) }))
})
```

- Use `pgTable`, `unique`, `uniqueIndex`, `index`, `check`, `primaryKey` and `foreignKey` from `packages/db/src/table.ts`, and name each constraint below the columns. Add every table to `packages/db/src/schema.ts`. Columns come from `drizzle-orm/pg-core`.
- Several writes that belong together: `effect.pipe(db.transaction)`. Every query inside joins it; there is no `tx`.
- Inside a transaction, PostgreSQL refuses every query after a failed one. To catch a violation there and go on, give the write its own `db.transaction` first (a savepoint), then `catchConstraints`.
- Pipe work that is only correct in a transaction (`select … for update`, advisory locks) through `requireTransaction`: calling it without one does not compile.
- `db.afterCommit(effect)` runs once the transaction commits. It is lost if the process stops first.
- A migration can run code: `packages/db/drizzle/README.md`.

## Imports

Import through a package subpath (`@repo/domain/note`, `@repo/contract/api`, `@repo/db/db`), never a package root: no package has a `"."` export or a root `index.ts`. A domain module may have one `index.ts` behind its subpath; everywhere else `package.json` `exports` names each file a consumer needs.
