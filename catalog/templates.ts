import * as Catalog from "@stack-effect/author"

/**
 * Every catalog file is `createOnly`: Stack Effect keeps no record of installed blocks,
 * so a plain file would be rewritten by every later `add`, dropping hand edits and
 * earlier block wiring (docs/decisions/0008-catalog.md).
 */
const createOnly = { createOnly: true } as const

/** Copies `<definition>/templates/**` into the selected target. */
export const copyTemplates = (definition: string) =>
  Catalog.copyAll(`${definition}/templates`, createOnly)

export const copyTemplate = (source: string, destination: string) =>
  Catalog.copy(source, destination, createOnly)
