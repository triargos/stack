import { Effect } from "effect"
import { createHash, createHmac, X509Certificate } from "node:crypto"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { setTimeout } from "node:timers/promises"
import { chromium, type Page } from "playwright"
import { logPath, step, StepFailed } from "./command.ts"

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

/** The code of the last email to `email`, which the app prints. */
const readLoginCode = async (email: string, except?: string): Promise<string> => {
  for (let tries = 0; tries < 100; tries++) {
    const log = await readFile(logPath, "utf8")
    const code = [...log.matchAll(/^.*Email to (\S+): (\d{8}) is your login code/gm)]
      .filter(([, recipient]) => recipient === email)
      .at(-1)?.[2]
    if (code !== undefined && code !== except) return code
    await setTimeout(100)
  }
  throw new Error(`The app printed no login code for ${email}`)
}

/** Does what the open login dialog asks, up to the code from the email. Returns that code. */
const confirmEmail = async (page: Page, email: string, previousCode?: string) => {
  const newLogin = page.getByRole("textbox", { name: "Email" })
  const sendCode = page.getByRole("button", { name: "Email me a code" })
  await sendCode.waitFor()
  if (await newLogin.isVisible()) await newLogin.fill(email)
  await sendCode.click()
  await page.getByRole("textbox", { name: "Code from the email" }).waitFor()
  const code = await readLoginCode(email, previousCode)
  await page.getByRole("textbox", { name: "Code from the email" }).fill(code)
  await page.getByRole("dialog").getByRole("button", { name: "Log in" }).click()
  return code
}

/** What an authenticator app shows for `secret` right now. */
const authenticatorCode = (secret: string) => {
  const bits = [...secret].map((character) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(character).toString(2).padStart(5, "0"),
  )
  const bytes = bits.join("").match(/.{8}/g) ?? []
  const timeStep = Buffer.alloc(8)
  timeStep.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const mac = createHmac("sha1", Buffer.from(bytes.map((byte) => Number.parseInt(byte, 2))))
    .update(timeStep)
    .digest()
  const code = (mac.readUInt32BE(mac.readUInt8(19) & 15) & 0x7fffffff) % 1_000_000
  return String(code).padStart(6, "0")
}

/** Turns two-factor authentication on with a code spaced as the apps show it, logs out, and gets back in with a recovery code only. */
export const useTwoFactor = (url: string) => async (page: Page) => {
  const violations: Array<string> = []
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) violations.push(message.text())
  })
  const email = `ada-${Date.now()}@example.com`
  await page.goto(`${url}/security`)
  const code = await confirmEmail(page, email)
  await page.getByRole("button", { name: "Turn on" }).click()
  const secret = await page.locator("code").innerText()
  await page
    .getByRole("textbox", { name: "Code from the app" })
    .fill(authenticatorCode(secret).replace(/^.../, "$& "))
  await page.getByRole("button", { name: "Confirm" }).click()
  const recoveryCodes = page.getByRole("region", { name: "Recovery codes" }).getByRole("listitem")
  const recoveryCode = await recoveryCodes.first().innerText()

  await page.getByRole("button", { name: "Log out", exact: true }).click()
  await page.waitForURL(`${url}/`)
  await page.goto(`${url}/security`)
  await confirmEmail(page, email, code)
  await page.getByRole("textbox", { name: "recovery code" }).fill(recoveryCode)
  await page.getByRole("dialog").getByRole("button", { name: "Log in" }).click()
  await page.getByText(`You are logged in as ${email}.`).waitFor()

  if (violations.length > 0) throw new Error(violations.join("\n"))
}

/** Logs in when the page asks to, is refused an empty note, creates one, and sees it listed, also after a reload. */
export const createNote = (url: string) => async (page: Page) => {
  const errors: Array<string> = []
  page.on("pageerror", (error) => errors.push(error.message))
  const create = page.getByRole("button", { name: "Create" })
  const text = `Buy milk ${Date.now()}`
  const note = page.getByRole("listitem").filter({ hasText: text })

  await page.goto(`${url}/notes`)
  await confirmEmail(page, `grace-${Date.now()}@example.com`)
  await create.click()
  await page.getByRole("alert").filter({ hasText: "Write some text for the note." }).waitFor()

  await page.getByRole("textbox", { name: "New note" }).fill(text)
  await create.click()
  await note.waitFor()

  const background = await create.evaluate((button) => getComputedStyle(button).backgroundColor)
  if (background === "rgba(0, 0, 0, 0)") throw new Error("the Create button has no styles")

  await page.reload()
  await note.waitFor()

  if (errors.length > 0) throw new Error(`the page threw ${errors.join(", ")}`)
}

export const showsHeading = (url: string, name: string) => async (page: Page) => {
  await page.goto(url)
  await page.getByRole("heading", { name, exact: true }).waitFor()
}
