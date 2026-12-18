import * as Alchemist from 'alchemy/Alchemist';
import { AlchemyContext } from 'alchemy/AlchemyContext';
import { isResolved } from 'alchemy/Diff';
import type { ConfiguredStack } from 'alchemy/Stack';
import { Stage } from 'alchemy/Stage';
import type { StateService } from 'alchemy/State';
import * as CliError from 'effect/cli/CliError';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Layer from 'effect/Layer';
import * as Match from 'effect/Match';
import * as Option from 'effect/Option';
import * as Path from 'effect/Path';
import * as ChildProcess from 'effect/process/ChildProcess';
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner';
import type * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';
import * as Stdio from 'effect/Stdio';
import * as Stream from 'effect/Stream';

import * as os from 'node:os';
import { fileURLToPath } from 'node:url';

export const repoRoot = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');

// The same in every worktree: each has its own `.alchemy/`, and Docker names carry a random instance id.
export const stage = 'local';

class CommandError extends Schema.TaggedError<CommandError>()('CommandError', {
  command: Schema.String,
  reason: Schema.String,
}) {
  override get [CliError.userMessage]() {
    return `Cannot run \`${this.command}\`: ${this.reason}`;
  }
}

export const everyDeploy = ({ news, output }: { readonly news: unknown; readonly output: unknown }) =>
  Effect.succeed(output !== undefined && isResolved(news) ? { action: 'update' as const } : undefined);

// Ctrl-C already reaches the child, and a second SIGINT means "force" to some (alchemy dev): wait before sending one.
export const attached = (
  command: string,
  args: ReadonlyArray<string>,
  options: {
    readonly env?: Readonly<Record<string, string | Redacted.Redacted<string> | undefined>>;
    readonly cwd?: string;
    // Output through this process instead of inherited: an Alchemy CLI ends its stdout as it exits, and when that is a
    // socket (a parent's pipe from Node), the socket shuts for every process that shares it, this one included.
    readonly forward?: boolean;
  } = {},
) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const stdio = yield* Stdio.Stdio;
    const output = options.forward ? 'pipe' : 'inherit';
    const handle = yield* spawner.spawn(
      ChildProcess.make(command, args, {
        ...(options.env === undefined ? {} : { env: options.env, extendEnv: true }),
        ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
        stdin: 'inherit',
        stdout: output,
        stderr: output,
        detached: false,
      }),
    );
    const forwarded = options.forward
      ? Effect.all([Stream.run(handle.stdout, stdio.stdout()), Stream.run(handle.stderr, stdio.stderr())], {
          concurrency: 2,
        })
      : Effect.void;
    return yield* Effect.zipWith(handle.exitStatus, forwarded, (status) => status, { concurrent: true }).pipe(
      Effect.map(
        Match.valueTags({
          Exited: ({ code }) => Number(code),
          // A shell's convention: 128 plus the signal's number.
          Signaled: ({ signal }) => 128 + ((os.constants.signals as Record<string, number>)[signal] ?? 0),
        }),
      ),
      Effect.onInterrupt(() =>
        handle.exitCode.pipe(
          Effect.timeoutOption('2 seconds'),
          Effect.flatMap(
            Option.match({
              onSome: () => Effect.void,
              onNone: () => handle.kill({ killSignal: 'SIGINT', forceKillAfter: '20 seconds' }),
            }),
          ),
          Effect.ignore,
        ),
      ),
      // `Command.runWith` returns void, so the child's code becomes the process's here.
      Effect.tap((code) => Effect.sync(() => void (process.exitCode = code))),
    );
  }).pipe(
    Effect.scoped,
    Effect.mapError(
      (error) =>
        new CommandError({
          command,
          reason: error.reason._tag === 'NotFound' ? 'no such command or directory' : error.message,
        }),
    ),
  );

export class NotStartedError extends Schema.TaggedError<NotStartedError>()('NotStartedError', {
  stage: Schema.String,
  reason: Schema.String,
}) {
  override get [CliError.userMessage]() {
    return `Stage ${this.stage} has not started fully yet (${this.reason}): run \`pnpm dev\`.`;
  }
}

// What the stack (`dev/stack.ts`) returns. Alchemy writes it after every full start, so a failed start leaves the previous one.
const StageOutput = Schema.Struct({ url: Schema.String });

// Where the app answered at the last full start; none before the first.
export const lastUrl = (state: StateService, stack: string) =>
  state
    .getOutput({ stack, stage })
    .pipe(
      Effect.flatMap((output) =>
        output == null
          ? Effect.succeedNone
          : Effect.map(Schema.decodeUnknownEffect(StageOutput)(output), ({ url }) => Option.some(url)),
      ),
    );

// The stack as `alchemy dev` declares it, deploying nothing: its resources, its providers and its state store, built
// into the caller's scope (`alchemy logs` does the same, `Alchemist/Logs.ts`).
export const compile = <Output>(stack: ConfiguredStack<Output, unknown>) =>
  stack.pipe(
    Effect.provideService(Stage, stage),
    Effect.provide(
      Alchemist.layer().pipe(
        Layer.provideMerge(
          Layer.succeed(AlchemyContext, { dotAlchemy: `${repoRoot}/.alchemy`, dev: false, adopt: false }),
        ),
      ),
    ),
  );

class AlreadyRunningError extends Schema.TaggedError<AlreadyRunningError>()('AlreadyRunningError', {
  pid: Schema.String,
}) {
  override get [CliError.userMessage]() {
    return `\`pnpm dev\` already runs in this worktree (process ${this.pid}): stop it first.`;
  }
}

const pidFile = `${repoRoot}/.alchemy/dev.pid`;

// Signal 0 only checks that the process exists; it throws once the process is gone.
const isAlive = (pid: number) =>
  Effect.try({ try: () => process.kill(pid, 0), catch: () => 'gone' as const }).pipe(Effect.orElseSucceed(() => false));

// What a pid file says when a process wants to hold it.
type PidFile = Data.TaggedEnum<{
  Absent: {};
  Running: { readonly pid: string };
  Stale: { readonly pid: string };
}>;
const PidFile = Data.taggedEnum<PidFile>();

class HeldError extends Schema.TaggedError<HeldError>()('HeldError', { pid: Schema.String }) {}

// The process of the `pnpm dev` that runs in this worktree, if one does.
export const runningPid = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const pid = yield* fs.readFileString(pidFile).pipe(Effect.option);
  if (Option.isNone(pid)) return Option.none<string>();
  return (yield* isAlive(Number(pid.value))) ? pid : Option.none<string>();
});

// One process at a time holds `file`, for the caller's scope. A file left by a killed holder is taken over once its
// process is gone.
export const holdPidFile = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const self = String(process.pid);

    const found = fs.writeFileString(file, self, { flag: 'wx' }).pipe(
      Effect.as(PidFile.Absent()),
      Effect.catchReason('PlatformError', 'AlreadyExists', () =>
        Effect.flatMap(fs.readFileString(file), (pid) =>
          Effect.map(isAlive(Number(pid)), (alive) => (alive ? PidFile.Running({ pid }) : PidFile.Stale({ pid }))),
        ),
      ),
    );

    const claim = Effect.flatMap(
      found,
      PidFile.$match({
        Absent: () => Effect.void,
        Stale: () => fs.writeFileString(file, self),
        Running: ({ pid }) => Effect.fail(new HeldError({ pid })),
      }),
    );

    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* Effect.acquireRelease(claim, () => fs.remove(file).pipe(Effect.ignore));
  });

// One `pnpm dev` per worktree: a second would rerun the seeds against the live database and fail on the app's port.
// Also creates `.alchemy/`, which a fresh worktree has none of until `alchemy dev` writes its state.
export const holdStage = holdPidFile(pidFile).pipe(
  Effect.catchTag('HeldError', ({ pid }) => Effect.fail(new AlreadyRunningError({ pid }))),
);
