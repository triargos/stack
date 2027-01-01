# stack

A standalone [Stack Effect](https://stack-effect.lloydrichards.dev) catalog. `stack-effect create` with this catalog gives a pnpm monorepo with one package per layer and an Effect `HttpApi` server, with an `effect/ui` web app; `stack-effect add` adds blocks to it.

## Use

The catalog is served from GitHub Pages at `https://triargos.github.io/stack/catalog.json` (`.github/workflows/pages.yml` publishes it on every push to `main`).

```sh
pnpm dlx stack-effect@0.30.0 create my-app --yes --package-manager pnpm --typescript 7 \
  --catalog stack=https://triargos.github.io/stack/catalog.json --target web/
cd my-app && pnpm install && pnpm check
export APP_ENVIRONMENT=production
export DATABASE_URL=postgres://user:password@127.0.0.1:5432/my_app   # any Postgres 18
pnpm db:migrate && pnpm test
pnpm build && pnpm start   # http://127.0.0.1:3000: the web app, and GET /api/health -> {"status":"ok"}
```

`web` is a block: with `--target server/` instead, the app has no `apps/web`, and `stack-effect add --yes --target web/` adds it later.

The app follows the effect-ddd skill, vendored in `.agents/skills/effect-ddd/` and pinned in `skills-lock.json` as `npx skills` writes it. `pnpm install` links `.claude/skills` to `../.agents/skills` (the root `prepare` script), so pi and Claude Code both read it. The app's `AGENTS.md` lists the commands, where the skill's folders live, and the import rule.

| Package                     | Holds                                                                                                                                                      | Imports                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `packages/domain`           | per module: aggregate, rules, errors, the repository port. Pure                                                                                            | nothing                   |
| `packages/db`               | the `Db` service, tables, migrations, the migrate entrypoint                                                                                               | nothing                   |
| `packages/contract`         | everything a client sees: the `HttpApi` (endpoints, payloads, HTTP errors), the view schemas, `IdentityMiddleware` with `CurrentUser`; no server-only code | domain                    |
| `packages/modules`          | per module: `application/` (use cases), `view/` (views port), `infrastructure/` (Drizzle adapters)                                                         | domain, contract, db      |
| `packages/auth-kit` (block) | AuthKit: the parts to build a login from                                                                                                                   | nothing                   |
| `apps/server`               | controllers, error mapping, the identity adapter, wiring                                                                                                   | domain, contract, modules |
| `apps/web` (block)          | the `effect/ui` app: `routes.ts` (pages by URL), `app.ts` (the root), `pages/`, and `ApiClient`, made from `@repo/contract/api`                            | contract                  |

Every import goes through a subpath named in the package's `exports` (`@repo/domain/note`, `@repo/contract/api`, `@repo/db/db`); no package has a `"."` export or a root `index.ts`. Only `packages/db` and `packages/modules/src/**/infrastructure/**` may import `drizzle-orm` or `@repo/db/*`.

`--target server/:example` (or `stack-effect add --yes --target server/:example` in an existing app) adds the `example` block: one `Note` aggregate through every layer, with `POST /api/notes` (answers the note, read back) and `GET /api/notes`, a test of the use case on `CreateNoteServiceLayerNoDeps` with a fake repository, and a test of the Drizzle adapters against a migrated `DATABASE_URL`. Copy it for the next aggregate. The block's server edits print imports with semicolons, so run `pnpm format` after it (stack-effect lists it as a skipped script).

## Web

Every endpoint of `Api` is under `/api`; every other path is a page. In production the server is the only process: it answers `/api`, and serves `apps/web/dist`, which `pnpm build` writes, for the rest. Under `pnpm dev` the proxy sends `/api` to the server and everything else to Vite, on one HTTPS URL, and an edit reloads the page.

`--target web/:notes-page` adds the demo, and the `example` and `ui` blocks it needs: a page at `/notes` that lists and creates notes. A block adds a page of its own the same way, with two structured edits: a field of `Route.union` in `src/routes.ts`, and the same field of `AppRoute.match` in `src/app.ts` (`catalog/blocks/notes-page/notes-page.ts`).

## UI components

`--target web/:ui` adds Tailwind and [shadcn-effect](https://www.shadcn-effect.com), shadcn/ui's components on `effect/ui/kit`, until our own design system takes its place. It brings button, input, label, field, card and alert; the app gets any other with:

```sh
pnpm --filter ./apps/web ui:add @shadcn-effect/dialog
```

The components are the app's own files, in `apps/web/src/components/ui/`. The colors and the radius are CSS variables in `apps/web/src/style.css`.

## Database

The app has one `PgClient` (`@effect/sql-pg`), built by `DbLayer` in `packages/db/src/db.ts` from the redacted `DATABASE_URL`; Drizzle runs on it. Each adapter's layer provides `DbLayer`, and a layer is built once per app, so every adapter shares one pool. The base server uses no adapter, so it starts without `DATABASE_URL`; with the `example` block it needs it.

Queries on `Db` fail with tagged errors that name the constraints of their table (`packages/db/src/table.ts`), so an adapter catches the few it expects with `catchConstraints` and dies on the rest. `packages/db/src/schema.ts` lists every table; a block adds its own with `objectField`.

- `pnpm db:generate`: drizzle-kit writes a migration to `packages/db/drizzle/` from the `src/*-table.ts` files.
- `pnpm db:migrate`: applies the migrations in `packages/db/drizzle/` to `DATABASE_URL`, each with the `migration.ts` beside it, if any, in one transaction.
- `pnpm test` needs a migrated `DATABASE_URL` once a package has a database test (the `example` block's `packages/modules`). That test inserts notes with fresh ids and leaves them; the tests in `packages/db` make tables of their own in a transaction that rolls back.

## Login

Requests act for a `CurrentUser { id, email, name }` (`@repo/contract/identity`), which `IdentityMiddleware` provides. A new app has one fixed user under `pnpm dev` and refuses everyone anywhere else (`apps/server/src/identity.ts`); the `auth-kit` block replaces that file.

- `--target server/:login`: login with an emailed code, sessions, and two-factor authentication for who turns it on.
- `--target web/:login-page` (brings the `ui` block): puts the whole web app behind the login, and adds `/security`. Every URL shows the login page to who is not logged in. A login loads the URL again, also from the link in the email, which leads only to a page of the app; Back never shows what the last person saw; unsaved input is lost too. A page gets the user with `reads: { user: CurrentUser }`.

The app's login is one declaration, in code it owns. Another method or rule is one more entry:

```ts
export class LoginService extends AuthFlow.Service<LoginService>()("LoginService", {
  methods: [EmailLogin, TwoFactorLogin],
  policies: [SameUserPolicy, AllowedDomainPolicy, RegistrationPolicy, TwoFactorPolicy],
}) {}
```

A login at GitHub, Google, Linear or another service in Better Auth's `social-providers` is an `OAuthLogin`: a declaration, a layer of two lines, and the web app has its button (`packages/auth-kit/README.md`).

An endpoint that needs a login within the last ten minutes says so. The web app then asks the user to confirm that it is them, with any login method, on every page:

```ts
HttpApiEndpoint.post("disableAuthenticator", "/authenticator/disable", {
  success: HttpApiSchema.NoContent,
}).middleware(RecentLoginPolicy.Require)
```

Two settings say who gets in, whatever the login method: `LOGIN_EMAIL_DOMAINS` (`example.com,example.org`, or `*`) and `REGISTRATION` (`open`, or `closed`: only who is a user already).

For a login of your own, take the blocks that `login` is made of, and write the declaration yourself:

- `--target server/:auth-kit`: `packages/auth-kit` with `AuthMethod`, `AuthPolicy` and `AuthFlow`, examples and instructions; sessions, users, and the two settings.
- `--target server/:two-factor`: `TwoFactorLogin` and `TwoFactorPolicy`, on an authenticator app and recovery codes.

## Email

`--target server/:email` (the `two-factor` and `login` blocks bring it) adds a port, `EmailService`, and a layer per way to send: `ConsoleEmailServiceLayer` and `ResendEmailServiceLayer`. `EmailServiceLayer` picks one of them by the app's environment, and nothing else knows them. A service that sends emails yields `EmailService` and provides `EmailServiceLayer` in its own layer. `ResendEmailServiceLayer` collects what is sent within 50 ms into one request of up to a hundred emails, keeps to Resend's rate limit, and still answers each email on its own. For another provider or a queue, write a layer and name it in `email-service-layer.ts`.

## Development and production

`APP_ENVIRONMENT` is the one switch, `development` or `production`, and `pnpm dev` sets the first. Where they differ, a layer picks by it, as in `email-service-layer.ts`: `{ development: ConsoleEmailServiceLayer, production: ResendEmailServiceLayer }`. Only the picked layer is built, so development needs none of production's settings. No service asks which environment it runs in.

## Production

`pnpm dev` takes the settings from `apps/server/.env.example` and makes up the secrets, which are empty there. Production has no defaults: the server does not start while one of these is missing.

| Setting                               | Is                                                                                                                                                              |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_ENVIRONMENT=production`          | real emails and real users, not the stand-ins of `development`                                                                                                  |
| `DATABASE_URL`, `BASE_URL`            | the database, and the app's `https://` URL                                                                                                                      |
| `LOGIN_EMAIL_DOMAINS`, `REGISTRATION` | who may log in                                                                                                                                                  |
| `SESSION_SECRET`, `ENCRYPTION_KEY`    | a different `openssl rand -base64 32` each. After a new encryption key, whoever has two-factor authentication logs in with a recovery code and sets it up again |
| `RESEND_API_KEY`, `EMAIL_FROM`        | how emails go out                                                                                                                                               |

The server's defences are in `apps/server/src/security.ts`. Left to you: an audit log, a list of a person's sessions, a check of dependencies for known vulnerabilities, and a review by someone outside.

## Checks

The app lints and formats through Vite+, configured in one root `vite.config.ts`. Its `pnpm check` runs `effect-tsgo vp check` (the format check, then lint: the vendored anti-slop rules, `tools/oxlint/boundaries`, `tools/oxlint/triargos` (our own rules), the import restrictions and every Effect language-service rule, all errors) and then `typecheck` (`effect-tsgo tsrs -b` in every package): the fast checks, with no tests. `pnpm lint`, `pnpm format` and `pnpm format:check` run one part. `pnpm test` runs vitest in every package. `pnpm integrity` fails a branch that weakens its own checks against `main`.

The app's Claude Code hooks (`.claude/settings.json`) and Pi extension (`.pi/extensions/lint.ts`, in a trusted project) run the package scripts: `pnpm format` after every edit, and `pnpm check` before the agent stops, handing back what fails.

## Build and verify

Node 26.15.1 or later, pnpm 12.9.1.

```sh
pnpm install
pnpm build     # writes dist/catalog.json; fails if a file contribution would overwrite an edited file
pnpm verify    # makes one app from the catalog and uses it; one line per step, stops at the first that fails
pnpm lint && pnpm format:check && pnpm typecheck
```

`pnpm verify` needs Docker, port 443 and Playwright's Chromium (`pnpm exec playwright install chromium`, once). `scripts/verify.ts` reads top to bottom as what it does:

1. Creates a bare app, which passes `pnpm check` and `pnpm test` and answers `/api/health` without a database.
2. Adds every block to it, one after the other, which gives the same app as `create` with every block; `pnpm check` and `pnpm build` pass, and `pnpm db:generate` finds nothing to migrate.
3. Creates a second app with `auth-kit` and `example`, for a login of its own: `pnpm check` passes, and `pnpm db:generate` finds nothing to migrate.
4. Runs `pnpm dev`: in Chromium the notes page asks for a login and creates a note over HTTPS, and `pnpm dev run pnpm test` passes. The blocks' own tests cover the rest, such as the typed database errors.
5. Starts the built app on the same database: its notes page works in Chromium, two-factor authentication guards a login, and an unknown path shows the not-found page.
6. Runs `pnpm dev down`, which must remove the app's PostgreSQL and route. Then the second app's tests pass on a PostgreSQL of its own, which its `pnpm dev down` removes too. The machine's `dev-proxy` stays if it ran before, and goes if this run started it.

The app is in a fresh temp folder. A run that passes removes it; a failed one keeps it and prints its path. Everything the commands print is in `dist/verify.log`. CI (`.github/workflows/ci.yml`) runs lint, format check, typecheck and verify on every push and pull request.

## Layout

```text
catalog/catalog.ts              the entry: registers every definition
catalog/templates.ts            copyTemplates / copyTemplate, always createOnly; replaceTemplate for a file a block replaces; the edits blocks share
catalog/targets/<name>/<name>.ts  a target or layer module definition
catalog/targets/<name>/templates/ the files it copies into its target
catalog/blocks/<block>/<block>.ts  a block: modules that add files and structured edits to targets
catalog/blocks/<block>/<layer>/templates/  the files a block copies into one layer package
catalog/blocks/<block>/replacements/  the files a block puts in the place of a target's
catalog/targets/workspace/gitignore  copied as .gitignore; outside templates/ so it does not act on this repo
catalog/targets/workspace/templates/.agents/skills/effect-ddd/  the vendored skill, byte-for-byte (the formatters ignore it)
scripts/build.ts                pnpm build
scripts/catalog-document.ts     builds dist/catalog.json
scripts/verify.ts               pnpm verify
scripts/verify/command.ts       a step's line, and running a command as a step
scripts/verify/catalog-server.ts  serves the catalog to verify
scripts/verify/browser.ts       what Chromium does with the web app
```

## Add a block

1. Write `catalog/blocks/<block>/<block>.ts` with a `Catalog.module` `on` the target it extends; copy its files with `copyTemplates("blocks/<block>/...")`. A block that reaches into the layer packages adds one internal module per package and requires them (`catalog/blocks/example/example.ts`). Edit existing files only with structured edits (`Catalog.mergeLayer`, `Catalog.typescript(...).callArgument`, `Catalog.packageJson()`); expose each file another package imports with `Catalog.packageJson().export`. Never use `Catalog.copy` or `Catalog.file` directly: every file must be `createOnly`, or a later `add` overwrites hand edits (`pnpm build` refuses it).
2. Put its files in `catalog/blocks/<block>/templates/`, laid out as they land in the target.
3. Add the module to `definitions` in `catalog/catalog.ts`.
4. Add it to the app in `scripts/verify.ts`: one `stackEffect(cwd, "add", "--yes", "--target", "server/:<block>")`. The block's own tests, in its templates, then run with the app's.
5. `pnpm verify`.
