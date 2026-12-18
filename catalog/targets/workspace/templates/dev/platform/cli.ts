import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';

import type { CompiledStack } from 'alchemy/Stack';
import { State, type StateService } from 'alchemy/State';
import type * as Cause from 'effect/Cause';
import * as CliConfig from 'effect/cli/CliConfig';
import * as CliError from 'effect/cli/CliError';
import * as Command from 'effect/cli/Command';
import * as GlobalFlag from 'effect/cli/GlobalFlag';
import * as Console from 'effect/Console';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Option from 'effect/Option';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';
import * as Stdio from 'effect/Stdio';

import stack from '../stack.ts';
import { Commands } from './commands.ts';
import { describe } from './describe.ts';
import { passthroughArgv } from './passthrough.ts';
import { proxyFolders, proxyLock, proxyState, rootCa } from './proxy.ts';
import { attached, compile, holdPidFile, holdStage, lastUrl, repoRoot, runningPid, stage } from './stage.ts';
import * as os from 'node:os';

// From the repository root, where `.alchemy/` is. No `.env` is read: the stack declares its config sources (`secrets`).
// Node reads `NODE_EXTRA_CA_CERTS` only as it starts: the app's health check through the proxy runs in this process.
const alchemy = (...args: ReadonlyArray<string>) =>
  attached(`${repoRoot}/node_modules/.bin/alchemy`, [...args, '--config', 'dev/stack.ts'], {
    cwd: repoRoot,
    env: { ALCHEMY_STAGE: stage, DO_NOT_TRACK: '1', NODE_EXTRA_CA_CERTS: rootCa },
  });

class ProxyError extends Schema.TaggedError<ProxyError>()('ProxyError', { reason: Schema.String }) {
  override get [CliError.userMessage]() {
    return `The HTTPS proxy ${this.reason}.`;
  }
}

// The machine's proxy stack (`proxy.ts`), its state outside every worktree. One worktree at a time: another waits.
const proxy = (...args: ReadonlyArray<string>) =>
  holdPidFile(proxyLock).pipe(
    Effect.retry({ while: (error) => error._tag === 'HeldError', schedule: Schedule.spaced('500 millis') }),
    Effect.timeoutOrElse({
      duration: '3 minutes',
      orElse: () =>
        Effect.fail(new ProxyError({ reason: `is held by another \`pnpm dev\` for 3 minutes (${proxyLock})` })),
    }),
    Effect.andThen(
      Effect.flatMap(FileSystem.FileSystem, (fs) =>
        Effect.forEach(proxyFolders, (folder) => fs.makeDirectory(folder, { recursive: true }), { discard: true }),
      ).pipe(Effect.orDie),
    ),
    Effect.andThen(
      attached(`${repoRoot}/node_modules/.bin/alchemy`, [...args, '--config', 'dev/platform/proxy.ts'], {
        cwd: repoRoot,
        env: { ALCHEMY_STAGE: stage, ALCHEMY_DIR: proxyState, DO_NOT_TRACK: '1' },
        // `alchemy dev` writes to this process's stdout after this stack's CLI has exited.
        forward: true,
      }),
    ),
    Effect.flatMap((code) =>
      code === 0
        ? Effect.void
        : Effect.fail(new ProxyError({ reason: `stack failed: \`alchemy ${args[0]}\` exited with ${code}` })),
    ),
    Effect.scoped,
  );

// Deployed before every stage: it does nothing when the proxy runs as declared.
const proxyUp = proxy('deploy', '--yes');

const down = Command.make('down', {}, () =>
  holdStage.pipe(Effect.andThen(alchemy('destroy', '--yes')), Effect.scoped),
).pipe(Command.withDescription("Remove everything this worktree's stage created: containers, volumes, secrets, data."));

class StopError extends Schema.TaggedError<StopError>()('StopError', { pid: Schema.String }) {
  override get [CliError.userMessage]() {
    return `\`pnpm dev\` (process ${this.pid}) still runs 30 s after Ctrl-C: kill -9 ${this.pid}`;
  }
}

// Ctrl-C to the `pnpm dev` of this worktree, from anywhere: the app stops, the containers keep running.
const stop = Command.make('stop', {}, () =>
  Effect.gen(function* () {
    const running = yield* runningPid;
    if (Option.isNone(running)) return yield* Console.log(`Stage ${stage} does not run in this worktree.`);
    const pid = running.value;
    // Gone in between: nothing left to stop.
    yield* Effect.sync(() => {
      try {
        process.kill(Number(pid), 'SIGINT');
      } catch {}
    });
    yield* runningPid.pipe(
      Effect.repeat({ until: Option.isNone, schedule: Schedule.spaced('250 millis') }),
      Effect.timeoutOrElse({ duration: '30 seconds', orElse: () => Effect.fail(new StopError({ pid })) }),
    );
    yield* Console.log(`Stopped \`pnpm dev\` (process ${pid}); the containers keep running.`);
  }),
).pipe(
  Command.withDescription("Stop this worktree's running `pnpm dev`, as Ctrl-C does; the containers keep running."),
);

const proxyDown = Command.make('down', {}, () => proxy('destroy', '--yes')).pipe(
  Command.withDescription("Remove the machine's HTTPS proxy; every stage's routes come back with the next `pnpm dev`."),
);

// The login keychain asks for the user's password itself. Other systems keep their trust stores elsewhere.
const proxyTrust = Command.make('trust', {}, () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    if (!(yield* fs.exists(rootCa)))
      return yield* new ProxyError({ reason: `has no CA yet (${rootCa}): run \`pnpm dev\`` });
    if (process.platform !== 'darwin')
      return yield* new ProxyError({ reason: `CA is ${rootCa}: add it to your browser's trust store by hand` });
    return yield* attached('security', [
      'add-trusted-cert',
      '-r',
      'trustRoot',
      '-k',
      `${os.homedir()}/Library/Keychains/login.keychain-db`,
      rootCa,
    ]);
  }),
).pipe(Command.withDescription("Trust the proxy's certificates in the macOS login keychain, for Chrome and Safari"));

const proxyCommand = Command.make('proxy').pipe(
  Command.withDescription("The machine's HTTPS proxy that every worktree's stage shares; `pnpm dev` starts it."),
  Command.withSubcommands([proxyDown, proxyTrust]),
);

const stageState = (state: StateService, stack: string) =>
  Effect.gen(function* () {
    const url = yield* lastUrl(state, stack);
    const pid = yield* runningPid;
    return Option.match(url, {
      onNone: () => `Stage ${stage} has not started yet: commands that need it say so.`,
      onSome: (url) =>
        Option.match(pid, {
          onSome: (pid) => `Stage ${stage} runs: the app answers at ${url} (process ${pid}).`,
          onNone: () => `Stage ${stage} is stopped; the app last answered at ${url}. Its containers may still run.`,
        }),
    });
  });

// The stage-level commands, and the ones the stack's resources bring: removing a resource removes its commands.
const devCommand = Effect.fn('devCommand')(function* (compiled: CompiledStack, state: StateService) {
  const resourceCommands = yield* Commands.collect(compiled, state);
  const dev: Command.Command<'dev', {}, {}, Cause.YieldableError, Command.Environment> = Command.make('dev', {}, () =>
    holdStage.pipe(Effect.andThen(proxyUp), Effect.andThen(alchemy('dev')), Effect.scoped),
  ).pipe(
    Command.withDescription('Bring up the stage and run the app until interrupted (dev/README.md).'),
    Command.withSubcommands([
      { group: 'Stage', commands: [stop, down, proxyCommand] },
      ...resourceCommands,
      { group: 'Help', commands: [describe(() => dev, stageState(state, compiled.name))] },
    ]),
  );
  return dev;
});

// The stack's own state store, which `compile` built.
const stateOf = (compiled: CompiledStack) => Context.get(compiled.services, State);

Effect.gen(function* () {
  const compiled = yield* compile(stack);
  const state = yield* stateOf(compiled);
  const dev = yield* devCommand(compiled, state);
  const argv = yield* (yield* Stdio.Stdio).args;
  yield* Command.runWith(dev, { version: '1.0.0' })(passthroughArgv(dev, argv));
}).pipe(
  Effect.scoped,
  Effect.provide([CliConfig.layer({ builtIns: [GlobalFlag.Help, GlobalFlag.Completions] }), NodeServices.layer]),
  NodeRuntime.runMain,
);
