// Pi's side of the lint hooks; Claude Code's is `.claude/settings.json`. Both run `tools/agent/lint.sh`.
// Pi loads project extensions only in a trusted project (`/trust`, or `--approve` in a headless run).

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
  ): Promise<{ readonly stdout: string; readonly code: number }>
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

const script = new URL("../../tools/agent/lint.sh", import.meta.url).pathname

const lint = (pi: Pi, context: Context, ...args: ReadonlyArray<string>) =>
  pi.exec("bash", [script, ...args], { cwd: context.cwd, timeout: 180_000, signal: context.signal })

export default function (pi: Pi) {
  // After every edit: format only, like Claude's PostToolUse. Pi's `edit` matches exact text, so the model is told when
  // formatting changed the file it just wrote.
  pi.on("tool_result", async (event, context) => {
    const path = event.input.path
    if (event.isError || (event.toolName !== "edit" && event.toolName !== "write") || path === undefined)
      return
    const { stdout } = await lint(pi, context, "format", path)
    if (stdout.trim() !== "formatted") return
    return {
      content: [
        ...event.content,
        { type: "text", text: `Formatted ${path}: read it again before the next edit.` },
      ],
    }
  })

  // Before Pi settles: lint every file the branch changed, and continue once with what's left. The same report twice
  // means the agent couldn't fix it, so Pi settles instead of looping.
  let lastReport: string | undefined
  pi.on("agent_before_settle", async (event, context) => {
    const { code, stdout } = await lint(pi, context, "changed")
    if (code === 0 || stdout === lastReport) {
      lastReport = undefined
      return
    }
    lastReport = stdout
    return {
      entries: [
        ...event.entries,
        { type: "custom_message", customType: "lint", content: stdout, display: true },
      ],
      continue: true,
    }
  })
}
