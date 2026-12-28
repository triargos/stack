import { Effect } from "effect"
import { createHash, X509Certificate } from "node:crypto"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { chromium, type Page } from "playwright"
import { step, StepFailed } from "./command.ts"

/** What signs the certificates of the machine's HTTPS proxy. */
const proxyIssuer = `${homedir()}/.local/state/dev-proxy/data/caddy/pki/authorities/local/intermediate.crt`

/** The Chromium flag that trusts the proxy's certificates, and no other unknown one. */
const trustingTheProxy = async () => {
  const key = new X509Certificate(await readFile(proxyIssuer)).publicKey.export({
    type: "spki",
    format: "der",
  })
  return `--ignore-certificate-errors-spki-list=${createHash("sha256").update(key).digest("base64")}`
}

/** A step in a Chromium of its own. */
export const inChromium = (name: string, use: (page: Page) => Promise<void>) =>
  step(
    `in Chromium, ${name}`,
    Effect.acquireUseRelease(
      Effect.promise(async () => chromium.launch({ args: [await trustingTheProxy()] })),
      (browser) =>
        Effect.tryPromise({
          try: async () => use(await browser.newPage()),
          catch: (error) => new StepFailed({ message: String(error) }),
        }),
      (browser) => Effect.promise(() => browser.close()),
    ),
  )

/** Is refused an empty note, creates one, and sees it listed, also after a reload. */
export const createNote = (url: string) => async (page: Page) => {
  const errors: Array<string> = []
  page.on("pageerror", (error) => errors.push(error.message))
  const create = page.getByRole("button", { name: "Create" })
  const text = `Buy milk ${Date.now()}`
  const note = page.getByRole("listitem").filter({ hasText: text })

  await page.goto(`${url}/notes`)
  await create.click()
  await page.getByRole("alert").filter({ hasText: "Write some text for the note." }).waitFor()

  await page.getByRole("textbox", { name: "New note" }).fill(text)
  await create.click()
  await note.waitFor()
  await page.reload()
  await note.waitFor()

  if (errors.length > 0) throw new Error(`the page threw ${errors.join(", ")}`)
}

export const showsHeading = (url: string, name: string) => async (page: Page) => {
  await page.goto(url)
  await page.getByRole("heading", { name, exact: true }).waitFor()
}
