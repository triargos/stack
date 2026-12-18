import * as CliConfig from 'effect/cli/CliConfig';
import * as Command from 'effect/cli/Command';
import * as CommandSpec from 'effect/cli/CommandSpec';
import * as Console from 'effect/Console';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { NeedsStart } from './commands.ts';

const lines = (root: Command.Command.Any, { builtIns }: CommandSpec.ResolveOptions) => {
  const walk = (command: Command.Command.Any, path: ReadonlyArray<string>, indent: string): ReadonlyArray<string> => {
    const spec = Option.getOrThrow(CommandSpec.resolve(root, path, { builtIns }));
    const usage = [
      path.length === 1 ? `pnpm ${spec.name}` : spec.name,
      ...spec.arguments.map(({ name, variadic, required }) =>
        required && (variadic?.min ?? 1) > 0 ? `<${name}${variadic ? '…' : ''}>` : `[${name}${variadic ? '…' : ''}]`,
      ),
      ...spec.flags.filter((flag) => flag.scope._tag !== 'Global').map(({ name }) => `[--${name}]`),
    ].join(' ');
    const needsStart = Context.get(command.annotations, NeedsStart) ? ' (needs `pnpm dev`)' : '';
    const children = command.subcommands.flatMap(({ commands }) => commands).filter((child) => !child.unlisted);
    return [
      `${usage.padEnd(Math.max(36 - indent.length, usage.length + 2))}${spec.description ?? ''}${needsStart}`,
      ...children.flatMap((child, index) => {
        const last = index === children.length - 1;
        const [first = '', ...rest] = walk(child, [...path, child.name], `${indent}${last ? '   ' : '│  '}`);
        return [`${indent}${last ? '└─ ' : '├─ '}${first}`, ...rest];
      }),
    ];
  };
  return walk(root, [root.name], '');
};

// A thunk: `root` contains this command. `stage` is the stage's state, one line, read when this command runs.
export const describe = <E, R>(root: () => Command.Command.Any, stage: Effect.Effect<string, E, R>) =>
  Command.make('describe', {}, () =>
    Effect.gen(function* () {
      const { builtIns } = yield* CliConfig.CliConfig;
      yield* Console.log([yield* stage, '', ...lines(root(), { builtIns })].join('\n'));
    }),
  ).pipe(Command.withDescription("Print the stage's state and every command, with its arguments and flags."));
