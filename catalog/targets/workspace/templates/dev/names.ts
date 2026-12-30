import { Array, pipe, String } from "effect"
import { Fnv1a } from "effect/encoding"
import { repoRoot } from "./stage.ts"

export const app = "{{stack:projectName}}"

const hash = (text: string) => String.padStart(Fnv1a.hash32(text).toString(16), 8, "0")

const dnsLabel = (name: string) =>
  pipe(name, String.toLowerCase, String.replaceAll(/[^a-z0-9]+/g, "-"), String.replaceAll(/^-+|-+$/g, ""))

export const shortLabel = (name: string, max: number) => {
  const label = dnsLabel(name)

  if (label.length <= max) {
    return label
  }

  const suffix = hash(name)

  return `${pipe(label, String.slice(0, max - suffix.length - 1), String.replace(/-+$/, ""))}-${suffix}`
}

export const folder = Array.lastNonEmpty(String.split(repoRoot, "/"))

const checkout = `${pipe(dnsLabel(folder), String.slice(0, 20), String.replace(/-+$/, ""))}-${hash(repoRoot)}`

export const name = shortLabel(`${app}-${checkout}`, 63)
