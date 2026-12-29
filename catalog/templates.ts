import * as Catalog from "@stack-effect/author"

/**
 * Every catalog file is `createOnly`: Stack Effect keeps no record of installed blocks,
 * so a plain file would be rewritten by every later `add`, dropping hand edits and
 * earlier block wiring (docs/decisions/0008-catalog.md).
 */
const createOnly = { createOnly: true } as const

export const copyTemplates = (definition: string) => Catalog.copyAll(`${definition}/templates`, createOnly)

export const copyTemplate = (source: string, destination: string) =>
  Catalog.copy(source, destination, createOnly)

/**
 * For the few files that hold one choice of the app, such as who its user is: the block's own file takes the place of
 * the target's, in a new app and in one that did not change it. One that did gets a conflict instead.
 */
export const replaceTemplate = (
  file: string,
  { from, over }: { readonly from: string; readonly over: string },
) =>
  Catalog.copy(`${from}/templates/${file}`, Catalog.targetPath(file), {
    previousContents: Catalog.template(`${over}/templates/${file}`),
  })

export const exportFile = (subpath: string, file: string) => Catalog.packageJson().export(subpath, file)

/** Adds `argument`, which `name` gives, to the app's `Api`. */
export const addToApi = (name: string, from: string, argument = name) =>
  Catalog.typescript(Catalog.targetPath("src/api.ts"), { from, named: [name] }).callArgument({
    target: "Api",
    call: 'HttpApi.make("api").add',
    argument,
  })

export const addTable = (field: string, name: string, from: string) =>
  Catalog.typescript(Catalog.targetPath("src/schema.ts"), { from, named: [name] }).objectField({
    target: "relations",
    call: "defineRelations",
    field,
    value: name,
  })

const routes = Catalog.targetPath("src/routes.ts")

const effectSchema = Catalog.typescript(routes, { from: "effect", named: ["Schema"] })

/** A page of the web app: its route, and what `src/app.ts` shows there. */
export const addPage = (page: {
  readonly route: string
  readonly url: string
  readonly urlUsesSchema?: true
  readonly name: string
  readonly from: string
  readonly view: string
}) => [
  (page.urlUsesSchema ? effectSchema : Catalog.typescript(routes)).objectField({
    target: "AppRoute",
    call: "Route.union",
    field: page.route,
    value: page.url,
  }),
  Catalog.typescript(Catalog.targetPath("src/app.ts"), { from: page.from, named: [page.name] }).objectField({
    target: "App",
    call: "AppRoute.match",
    field: page.route,
    value: page.view,
  }),
]
