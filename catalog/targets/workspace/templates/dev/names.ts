import { Array, Option, pipe, String } from "effect"
import { repoRoot } from "./stage.ts"

/** The app's name: in its URL, in its database's name, and in the line `pnpm dev` prints once it answers. */
export const app = "{{stack:projectName}}"

const codePoint = (char: string) => Option.getOrElse(String.codePointAt(char, 0), () => 0)

/** FNV-1a, as hex: short, stable across machines, enough to keep two long names apart. */
export const fnv1a = (input: string) =>
  String.padStart(
    Array.reduce(
      Array.fromIterable(input),
      0x811c9dc5,
      (hash, char) => Math.imul(hash ^ codePoint(char), 0x01000193) >>> 0,
    ).toString(16),
    8,
    "0",
  )

/** `name` in lowercase letters, digits and dashes: a DNS label, a database name. */
export const dnsLabel = (name: string) =>
  pipe(name, String.toLowerCase, String.replaceAll(/[^a-z0-9]+/g, "-"), String.replaceAll(/^-+|-+$/g, ""))

/** `name` as a label of at most `max` characters: past it, cut and suffixed with a hash of the whole name. */
export const shortLabel = (name: string, max: number) => {
  const label = dnsLabel(name)

  if (label.length <= max) {
    return label
  }

  const hash = fnv1a(name)

  return `${pipe(label, String.slice(0, max - hash.length - 1), String.replace(/-+$/, ""))}-${hash}`
}

/** The checkout's folder name, the branch's stand-in when there is none. */
export const folder = Array.lastNonEmpty(String.split(repoRoot, "/"))

/**
 * This checkout among every checkout on the machine: its folder, cut short, and a hash of its path, so two clones in
 * folders of one name stay apart. Fixed for the checkout's life: switching branches keeps its database.
 */
const checkout = `${pipe(dnsLabel(folder), String.slice(0, 20), String.replace(/-+$/, ""))}-${fnv1a(repoRoot)}`

/** The checkout's database on the machine's PostgreSQL, and its route file in the proxy's routes folder. */
export const name = shortLabel(`${app}-${checkout}`, 63)
