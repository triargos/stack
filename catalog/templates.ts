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
