import type { ResourceClassLike, ResourceLike } from 'alchemy/Resource';
import type { CompiledStack } from 'alchemy/Stack';
import { isResourceState, type StateService } from 'alchemy/State';
import type * as Cause from 'effect/Cause';
import * as CliError from 'effect/cli/CliError';
import * as Command from 'effect/cli/Command';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Record from 'effect/Record';
import * as Schema from 'effect/Schema';

import { passthroughCommand } from './passthrough.ts';
import { NotStartedError, stage } from './stage.ts';

// The commands a resource brings to `pnpm dev`, the way `logs` and `tail` come with an Alchemy provider: a declaration
// names them for a resource type, a layer implements them from the resource's output, and `collect` offers them for each
// resource the stack declares. Alchemy has no slot for custom operations, so the implementations sit in the stack's
// providers, keyed by resource type and declaration name: the platform declares some, a stack adds its own (`dev/stack.ts`).

export interface Declaration {
  readonly description: string;
  readonly config?: Command.Command.Config;
  // Everything after the command's name passes on as typed, to `to` (`passthrough.ts`); instead of `config`.
  readonly passthrough?: { readonly to: string; readonly min?: number };
  readonly examples?: ReadonlyArray<Command.Command.Example>;
}

type Input<D extends Declaration> = D extends { readonly passthrough: object }
  ? { readonly args: ReadonlyArray<string> }
  : D extends { readonly config: infer C extends Command.Command.Config }
    ? Command.Command.Config.Infer<C>
    : {};

// What every handler may use: the services `effect/cli` runs a command with.
type Handler<D extends Declaration> = (
  input: Input<D>,
) => Effect.Effect<unknown, Cause.YieldableError, Command.Environment>;

// What `collect` hands the command line: its input is whatever the declaration parses.
type ResourceCommand = Command.Command<string, never, {}, Cause.YieldableError, Command.Environment>;

// A resource as the stage last left it: what its provider's `logs` gets in Alchemy.
interface Deployed<R extends ResourceLike> {
  readonly props: R['Props'];
  readonly output: R['Attributes'];
}

// The commands of one resource, built for one deployment of it: none yet when the stage never started.
interface Implementation {
  readonly commands: (deployed: Option.Option<Deployed<ResourceLike>>) => ReadonlyArray<ResourceCommand>;
}

const keyPrefix = (type: string) => `dev/Commands/${type}/`;

const ImplementationKey = (type: string, name: string) =>
  Context.Service<Implementation, Implementation>()(`${keyPrefix(type)}${name}`);

class DuplicateCommandError extends Schema.TaggedError<DuplicateCommandError>()('DuplicateCommandError', {
  command: Schema.String,
}) {
  override get [CliError.userMessage]() {
    return `Two declarations bring the command \`${this.command}\`: rename one.`;
  }
}

// Marks a command whose resource has no output yet, for `describe`.
export const NeedsStart = Context.Reference<boolean>('dev/Commands/NeedsStart', { defaultValue: () => false });

const toCommand = <D extends Declaration>(name: string, declaration: D, handler: Handler<D>): ResourceCommand => {
  // `Input<D>` is what this declaration parses to; the parser's own type cannot see that through the generic.
  type Run<I> = (input: I) => ReturnType<Handler<D>>;
  return declaration.passthrough === undefined
    ? Command.make(name, declaration.config ?? {}, handler as Run<unknown>).pipe(
        Command.withDescription(declaration.description),
        Command.withExamples(declaration.examples ?? []),
      )
    : passthroughCommand(name, {
        description: declaration.description,
        to: declaration.passthrough.to,
        min: declaration.passthrough.min ?? 0,
        examples: declaration.examples ?? [],
      }).pipe(Command.withHandler(handler as Run<{ readonly args: ReadonlyArray<string> }>));
};

const declare = <R extends ResourceLike, const Ds extends Readonly<Record<string, Declaration>>>(
  resource: ResourceClassLike<R>,
  name: string,
  declarations: Ds,
) => ({
  // The handlers as a layer for the stack's `providers`, beside the resource's provider, as `RpcGroup.toLayer` does for
  // an RPC group. A missing name fails typecheck.
  toLayer: (make: (deployed: Deployed<R>) => { readonly [K in keyof Ds]: Handler<Ds[K]> }) =>
    Layer.succeed(ImplementationKey(resource.Type, name), {
      commands: (deployed) => {
        const handlers = Option.map(deployed, (resource) => make(resource as Deployed<R>));
        return Record.toEntries(declarations).map(([command, declaration]) =>
          Option.match(handlers, {
            onSome: (handlers) => toCommand(command, declaration, handlers[command]),
            onNone: () =>
              toCommand(
                command,
                declaration,
                () => new NotStartedError({ stage, reason: `${resource.Type} has no output` }),
              ).pipe(Command.annotate(NeedsStart, true)),
          }),
        );
      },
    }),
});

// Every command the stack's resources bring, one group per resource, with what the stage last recorded for it. A name
// two declarations bring fails: the command line could offer only one of them.
const collect = Effect.fn('Commands.collect')(function* (stack: CompiledStack, state: StateService) {
  const services = (stack.services as Context.Context<never>).mapUnsafe;
  const groups = yield* Effect.forEach(
    Record.toEntries(stack.resources),
    ([fqn, resource]) =>
      Effect.gen(function* () {
        const implementations: ReadonlyArray<Implementation> = Array.from(services)
          .filter(([key]) => key.startsWith(keyPrefix(resource.Type)))
          .map(([, implementation]) => implementation);
        if (implementations.length === 0) return [];
        const stored = yield* state.get({ stack: stack.name, stage: stack.stage, fqn });
        const deployed =
          isResourceState(stored) && 'attr' in stored && stored.attr !== undefined
            ? Option.some({ props: 'props' in stored ? stored.props : undefined, output: stored.attr })
            : Option.none();
        const commands = implementations.flatMap((implementation) => implementation.commands(deployed));
        return commands.length === 0 ? [] : [{ group: resource.Type.split('.').at(-1) ?? resource.Type, commands }];
      }),
    { concurrency: 'unbounded' },
  );
  const names = groups.flat().flatMap(({ commands }) => commands.map((command) => command.name));
  const duplicate = names.find((name, index) => names.indexOf(name) !== index);
  if (duplicate !== undefined) return yield* new DuplicateCommandError({ command: duplicate });
  return groups.flat();
});

export const Commands = Object.assign(declare, { collect });
