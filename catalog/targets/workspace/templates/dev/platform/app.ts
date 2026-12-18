import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import * as Console from 'effect/Console';
import * as Effect from 'effect/Effect';
import * as HttpClient from 'effect/http/HttpClient';
import * as Layer from 'effect/Layer';
import * as Schedule from 'effect/Schedule';

import { Commands } from './commands.ts';
import type { EnvValue } from './env.ts';
import { attached, everyDeploy } from './stage.ts';

interface Running {
  readonly url: string;
  readonly env: Readonly<Record<string, EnvValue>>;
}

// The app once it answers `healthPath`: what `run` and a stack's own commands reach. `server` only orders the health
// check after the dev server has started.
export interface App extends Resource<
  'Dev.App',
  Running & { readonly name: string; readonly healthPath: string; readonly server: string | undefined },
  Running
> {}

export const App = Resource<App>('Dev.App');

const appProvider = Provider.effect(
  App,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient.pipe(Effect.map((value) => HttpClient.filterStatusOk(value)));
    return {
      diff: everyDeploy,
      reconcile: Effect.fn('App.reconcile')(function* ({ news: { url, env, name, healthPath } }) {
        yield* client
          .get(`${url}${healthPath}`)
          .pipe(
            Effect.timeout('60 seconds'),
            Effect.retry({ schedule: Schedule.spaced('1 second').pipe(Schedule.upTo({ duration: '3 minutes' })) }),
          );
        // Agents wait for this exact line (AGENTS.md, dev/README.md).
        yield* Console.log(`${name} answers at ${url}`);
        return { url, env };
      }),
      delete: () => Effect.void,
    };
  }),
);

const AppCommands = Commands(App, 'platform', {
  run: {
    description: "Run any command with the app's environment",
    passthrough: { to: 'the command', min: 1 },
    examples: [{ command: 'pnpm dev run printenv BASE_URL', description: "the app's URL" }],
  },
});

const appCommands = AppCommands.toLayer(({ output: { env } }) => ({
  run: ({ args: [command = '', ...args] }) => attached(command, args, { env }),
}));

export const providers = Layer.mergeAll(appProvider, appCommands);
