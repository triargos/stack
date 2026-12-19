import { Array, Console, Effect, Option, Predicate, String } from "effect"
import { CliConfig, Command, CommandSpec } from "effect/cli"

// `<name>` when required, `[name]` when not; `…` when it takes many.
const usageOf = ({ name, variadic, required }: CommandSpec.Argument) => {
  const many = variadic === undefined ? "" : "…"

  return required && (variadic?.min ?? 1) > 0 ? `<${name}${many}>` : `[${name}${many}]`
}

const lines = (root: Command.Command.Any, { builtIns }: CommandSpec.ResolveOptions) => {
  const describeOne = (
    command: Command.Command.Any,
    spec: CommandSpec.Spec,
    path: ReadonlyArray<string>,
    indent: string,
  ): ReadonlyArray<string> => {
    const usage = Array.join(
      [
        path.length === 1 ? `pnpm ${spec.name}` : spec.name,
        ...Array.map(spec.arguments, usageOf),
        ...Array.map(
          Array.filter(spec.flags, (flag) => !Predicate.isTagged(flag.scope, "Global")),
          ({ name }) => `[--${name}]`,
        ),
      ],
      " ",
    )

    const children = Array.filter(
      Array.flatMap(command.subcommands, ({ commands }) => commands),
      (child) => !child.unlisted,
    )

    return [
      `${String.padEnd(usage, Math.max(36 - indent.length, usage.length + 2))}${spec.description ?? ""}`,
      ...Array.flatMap(children, (child, index) => {
        const last = index === children.length - 1
        const [first = "", ...rest] = walk(child, [...path, child.name], `${indent}${last ? "   " : "│  "}`)

        return [`${indent}${last ? "└─ " : "├─ "}${first}`, ...rest]
      }),
    ]
  }

  const walk = (
    command: Command.Command.Any,
    path: ReadonlyArray<string>,
    indent: string,
  ): ReadonlyArray<string> =>
    Option.match(CommandSpec.resolve(root, path, { builtIns }), {
      onNone: () => [],
      onSome: (spec) => describeOne(command, spec, path, indent),
    })

  return walk(root, [root.name], "")
}

/** Prints `stage`, the checkout's state in one line, then every command. `root` is a thunk: it contains this command. */
export const describe = <E, R>(root: () => Command.Command.Any, stage: Effect.Effect<string, E, R>) =>
  Command.make("describe", {}, () =>
    Effect.gen(function* () {
      const { builtIns } = yield* CliConfig.CliConfig
      yield* Console.log(Array.join([yield* stage, "", ...lines(root(), { builtIns })], "\n"))
    }),
  ).pipe(
    Command.withDescription("Print this checkout's state and every command, with its arguments and flags."),
  )
