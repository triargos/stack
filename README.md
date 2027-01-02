# stack

A [Stack Effect](https://stack-effect.lloydrichards.dev) catalog: it creates a pnpm monorepo with an Effect `HttpApi` server, one package per layer, PostgreSQL, and an optional `effect/ui` web app. Blocks add features to it.

## Use

You need Node 26.15.1 or later, pnpm, and Docker.

```sh
pnpm dlx stack-effect@0.30.0 create my-app --yes --package-manager pnpm --typescript 7 \
  --catalog stack=https://triargos.github.io/stack/catalog.json \
  --target web/:notes-page --target web/:login-page
cd my-app && pnpm install && pnpm format
pnpm dev    # prints the app's HTTPS URL, and the login codes it would email
```

The app's own `README.md` says how to run it, its `AGENTS.md` how to change it.

## Blocks

Pick them with `--target` at `create`, or later with `stack-effect add --yes --target <block>`, then `pnpm install && pnpm format`. Each brings the blocks it needs.

| Target               | Adds                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------- |
| `server/`            | the server alone                                                                            |
| `web/`               | the web app, which the server serves in production                                          |
| `web/:ui`            | Tailwind and [shadcn-effect](https://www.shadcn-effect.com) components, as files of the app |
| `server/:example`    | one `Note` aggregate through every layer, to copy for the next one                          |
| `web/:notes-page`    | a page on `example`                                                                         |
| `server/:login`      | login with an emailed code, sessions, two-factor authentication                             |
| `web/:login-page`    | puts the web app behind the login, and adds `/security`                                     |
| `server/:auth-kit`   | the parts to build a login of your own; `packages/auth-kit/README.md` says how              |
| `server/:two-factor` | two-factor authentication for such a login                                                  |
| `server/:email`      | an `EmailService` port: the console in development, Resend in production                    |

## Production

`pnpm dev` takes the settings from `apps/server/.env.example` and makes up the secrets, which are empty there. Production has no defaults: the server does not start while one of these is missing.

| Setting                               | Is                                                                                                                                                              |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_ENVIRONMENT=production`          | real emails and real users, not the stand-ins of `development`                                                                                                  |
| `DATABASE_URL`, `BASE_URL`            | the database, and the app's `https://` URL                                                                                                                      |
| `LOGIN_EMAIL_DOMAINS`, `REGISTRATION` | who may log in                                                                                                                                                  |
| `SESSION_SECRET`, `ENCRYPTION_KEY`    | a different `openssl rand -base64 32` each. After a new encryption key, whoever has two-factor authentication logs in with a recovery code and sets it up again |
| `RESEND_API_KEY`, `EMAIL_FROM`        | how emails go out                                                                                                                                               |

Left to you: an audit log, a list of a person's sessions, a check of dependencies for known vulnerabilities, and a review by someone outside.

## Work on the catalog

```sh
pnpm install
pnpm build     # writes dist/catalog.json
pnpm verify    # creates apps from the catalog and uses them; the log is dist/verify.log
pnpm lint && pnpm format:check && pnpm typecheck
```

`pnpm verify` needs Docker, port 443 and Chromium (`pnpm exec playwright install chromium`, once). A failed run keeps its app and prints the path. A push to `main` publishes the catalog.

- `catalog/targets/`: the packages and apps, each a definition and the `templates/` it copies.
- `catalog/blocks/`: the blocks, which add files and structured edits to targets.
- `catalog/templates.ts`: the helpers that both use.

## Add a block

1. Write `catalog/blocks/<block>/<block>.ts` with a `Catalog.module` `on` the target it extends; copy its files with `copyTemplates("blocks/<block>/...")`. A block that reaches into the layer packages adds one internal module per package and requires them (`catalog/blocks/example/example.ts`). Edit existing files only with structured edits (`Catalog.mergeLayer`, `Catalog.typescript(...).callArgument`, `Catalog.packageJson()`); expose each file another package imports with `Catalog.packageJson().export`. Never use `Catalog.copy` or `Catalog.file` directly: every file must be `createOnly`, or a later `add` overwrites hand edits (`pnpm build` refuses it).
2. Put its files in `catalog/blocks/<block>/templates/`, laid out as they land in the target.
3. Add the module to `definitions` in `catalog/catalog.ts`.
4. Add it to the app in `scripts/verify.ts`: one `stackEffect(cwd, "add", "--yes", "--target", "server/:<block>")`. The block's own tests, in its templates, then run with the app's.
5. `pnpm verify`.
