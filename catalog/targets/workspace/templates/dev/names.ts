import { Array, pipe, String } from "effect"
import { Fnv1a } from "effect/encoding"
import { repoRoot } from "./stage.ts"

/** The app's name: in its URL, in its database's name, and in the line `pnpm dev` prints once it answers. */
export const app = "{{stack:projectName}}"

/** Short, and enough to keep two long names apart. */
const hash = (text: string) => String.padStart(Fnv1a.hash32(text).toString(16), 8, "0")

/** `name` in lowercase letters, digits and dashes: a DNS label, a database name. */
const dnsLabel = (name: string) =>
  pipe(name, String.toLowerCase, String.replaceAll(/[^a-z0-9]+/g, "-"), String.replaceAll(/^-+|-+$/g, ""))

/** `name` as a label of at most `max` characters: past it, cut and suffixed with a hash of the whole name. */
export const shortLabel = (name: string, max: number) => {
  const label = dnsLabel(name)

  if (label.length <= max) {
    return label
  }

  const suffix = hash(name)

  return `${pipe(label, String.slice(0, max - suffix.length - 1), String.replace(/-+$/, ""))}-${suffix}`
}

/** The checkout's folder name, the branch's stand-in when there is none. */
export const folder = Array.lastNonEmpty(String.split(repoRoot, "/"))

/**
 * This checkout among every checkout on the machine: its folder, cut short, and a hash of its path, so two clones in
 * folders of one name stay apart. Fixed for the checkout's life: switching branches keeps its database.
 */
const checkout = `${pipe(dnsLabel(folder), String.slice(0, 20), String.replace(/-+$/, ""))}-${hash(repoRoot)}`

/** The checkout's database on the machine's PostgreSQL, and its route file in the proxy's routes folder. */
export const name = shortLabel(`${app}-${checkout}`, 63)
