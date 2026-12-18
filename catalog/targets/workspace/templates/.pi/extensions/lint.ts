// Pi's side of the agent hooks; Claude Code's is `.claude/settings.json`. Both run the package scripts.
// Pi loads project extensions only in a trusted project (`/trust`, or `--approve` in a headless run).
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

// The part of Pi's extension API this uses (docs/extensions.md); the package isn't a dependency of this repository.
interface Context {
  readonly cwd: string
  readonly signal?: AbortSignal
}
interface Pi {
  exec(
    command: string,
    args: ReadonlyArray<string>,
    options: { readonly cwd: string; readonly timeout: number; readonly signal?: AbortSignal },
  ): Promise<{ readonly stdout: string; readonly stderr: string; readonly code: number }>
  on(
    event: "tool_result",
    handler: (
      event: {
        readonly toolName: string
        readonly input: { readonly path?: string }
        readonly isError: boolean
        readonly content: ReadonlyArray<unknown>
      },
      context: Context,
    ) => Promise<object | undefined>,
  ): void
  on(
    event: "agent_before_settle",
    handler: (
      event: { readonly entries: ReadonlyArray<unknown> },
      context: Context,
    ) => Promise<object | undefined>,
  ): void
}

const workspaceRoot = new URL("../..", import.meta.url).pathname

const pnpm = (pi: Pi, context: Context, ...args: ReadonlyArray<string>) =>
  pi.exec("pnpm", ["-s", ...args], { cwd: workspaceRoot, timeout: 180_000, signal: context.signal })

const contents = (file: string) => readFileSync(file, "utf8")

export default function (pi: Pi) {
  // After every edit: format the edited file. Pi's `edit` matches exact text, so the model is told when formatting
  // changed the file it just wrote.
  pi.on("tool_result", async (event, context) => {
    if (
      event.isError ||
      (event.toolName !== "edit" && event.toolName !== "write") ||
      event.input.path === undefined
    ) {
      return
    }
    const file = resolve(context.cwd, event.input.path)
    const before = contents(file)
    await pnpm(pi, context, "format", file)
    if (contents(file) === before) return
    return {
      content: [
        ...event.content,
        { type: "text", text: `Formatted ${event.input.path}: read it again before the next edit.` },
      ],
    }
  })

  // Before Pi settles: `pnpm check`, and continue once with what fails. If it still fails after that continuation,
  // Pi settles instead of looping.
  let continued = false
  pi.on("agent_before_settle", async (event, context) => {
    const { code, stdout, stderr } = await pnpm(pi, context, "check")
    if (code === 0 || continued) {
      continued = false
      return
    }
    continued = true
    const report = `\`pnpm check\` fails:\n\n${stdout}${stderr}`
    return {
      entries: [
        ...event.entries,
        { type: "custom_message", customType: "check", content: report, display: true },
      ],
      continue: true,
    }
  })
}
