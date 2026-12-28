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
