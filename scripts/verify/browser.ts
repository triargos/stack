import { Effect } from "effect"
import { createHash, X509Certificate } from "node:crypto"
import { chromium, type Page } from "playwright"
import { CheckFailedError } from "./scenario.ts"

const launch = (args: ReadonlyArray<string>) =>
  Effect.acquireRelease(
    Effect.promise(() => chromium.launch({ args: [...args] })),
    (browser) => Effect.promise(() => browser.close()),
  )

/** The Chromium flag that trusts certificates `issuer` (PEM) signed, and no other unknown one. */
export const trusting = (issuer: string) => {
  const key = new X509Certificate(issuer).publicKey.export({ type: "spki", format: "der" })
  return `--ignore-certificate-errors-spki-list=${createHash("sha256").update(key).digest("base64")}`
}

const useNotesPage = async (page: Page, url: string) => {
  const errors: Array<string> = []
  page.on("pageerror", (error) => errors.push(error.message))
  const input = page.getByRole("textbox", { name: "New note" })
  const create = page.getByRole("button", { name: "Create" })
  const text = `Buy milk ${Date.now()}`
  const note = page.getByRole("listitem").filter({ hasText: text })

  await page.goto(`${url}/notes`)
  await create.click()
  await page.getByRole("alert").filter({ hasText: "Write some text for the note." }).waitFor()

  await input.fill(text)
  await create.click()
  await note.waitFor()
  await page.reload()
  await note.waitFor()

  if (errors.length > 0) throw new Error(`the page threw ${errors.join(", ")}`)
}

const showHeadings = async (page: Page, url: string, headings: Record<string, string>) => {
  for (const [path, name] of Object.entries(headings)) {
    await page.goto(`${url}${path}`)
    await page.getByRole("heading", { name, exact: true }).waitFor()
  }
}

const inBrowser = (args: ReadonlyArray<string>, use: (page: Page) => Promise<void>) =>
  Effect.gen(function* () {
    const browser = yield* launch(args)
    yield* Effect.tryPromise({
      try: async () => use(await browser.newPage()),
      catch: (error) => new CheckFailedError({ detail: String(error) }),
    })
  }).pipe(Effect.scoped)

/** Loads each path in Chromium and waits for its heading. */
export const pagesShow = (url: string, headings: Record<string, string>) =>
  inBrowser([], (page) => showHeadings(page, url, headings))

/** Loads /notes in Chromium, is refused an empty note, creates one, and sees it listed, also after a reload. */
export const notesPageRoundTripAt = (url: string, args: ReadonlyArray<string> = []) =>
  inBrowser(args, (page) => useNotesPage(page, url))
