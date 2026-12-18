import * as Array from 'effect/Array';
import * as Argument from 'effect/cli/Argument';
import * as Command from 'effect/cli/Command';
import * as Context from 'effect/Context';
import * as Match from 'effect/Match';
import * as Option from 'effect/Option';

const Passthrough = Context.Reference<boolean>('dev/Passthrough', { defaultValue: () => false });

export const passthroughCommand = (
  name: string,
  spec: {
    readonly description: string;
    readonly to: string;
    readonly min?: number;
    readonly examples?: ReadonlyArray<Command.Command.Example>;
  },
): Command.Command<string, { readonly args: ReadonlyArray<string> }> =>
  Command.make(name, {
    args: Argument.String('args').pipe(
      Argument.variadic({ min: spec.min ?? 0 }),
      Argument.withDescription(`passed to ${spec.to} as given, flags included`),
    ),
  }).pipe(
    Command.withDescription(spec.description),
    Command.withExamples(spec.examples ?? []),
    Command.annotate(Passthrough, true),
  );

// The deepest command `argv` names, and how many words name it.
const resolve = (command: Command.Command.Any, argv: ReadonlyArray<string>, depth = 0): [Command.Command.Any, number] =>
  Option.match(
    Array.findFirst(
      command.subcommands.flatMap((group) => group.commands),
      (child) => child.name === argv[depth],
    ),
    { onNone: () => [command, depth], onSome: (child) => resolve(child, argv, depth + 1) },
  );

// Inserts `--` so the parser leaves the arguments alone; a leading `--help` stays the command's, `-- --help` passes on.
export const passthroughArgv = (root: Command.Command.Any, argv: ReadonlyArray<string>): ReadonlyArray<string> => {
  const [command, depth] = resolve(root, argv);
  if (!Context.get(command.annotations, Passthrough)) return argv;
  return Match.value(argv[depth]).pipe(
    Match.when('--', () => argv),
    Match.when(Match.is('--help', '-h'), (flag) => [...argv.slice(0, depth), flag]),
    Match.orElse(() => [...argv.slice(0, depth), '--', ...argv.slice(depth)]),
  );
};
