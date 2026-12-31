import * as Catalog from "@stack-effect/author"

/** `createOnly`: a later `add` would otherwise overwrite what the developer changed. */
const createOnly = { createOnly: true } as const

export const copyTemplates = (definition: string) => Catalog.copyAll(`${definition}/templates`, createOnly)

export const copyTemplate = (source: string, destination: string) =>
  Catalog.copy(source, destination, createOnly)

/** A file that the app changed gives a conflict instead. */
export const replaceTemplate = (
  file: string,
  { from, over }: { readonly from: string; readonly over: string },
) =>
  Catalog.copy(`${from}/templates/${file}`, Catalog.targetPath(file), {
    previousContents: Catalog.template(`${over}/templates/${file}`),
  })

export const exportFile = (subpath: string, file: string) => Catalog.packageJson().export(subpath, file)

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

export const addPage = (page: {
  readonly route: string
  readonly url: string
  /** What `url` uses besides `Route`. */
  readonly urlImports?: { readonly from: string; readonly named: ReadonlyArray<string> }
  readonly name: string
  readonly from: string
  readonly view: string
}) => [
  (page.urlImports ? Catalog.typescript(routes, page.urlImports) : Catalog.typescript(routes)).objectField({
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
