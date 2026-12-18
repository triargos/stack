import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as ChildProcess from 'effect/process/ChildProcess';
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner';
import * as Schema from 'effect/Schema';

import { reloadCommand, routesDir, upstreamHost } from './proxy.ts';
import { everyDeploy, repoRoot } from './stage.ts';
// `https://<host>` through the machine's proxy (`proxy.ts`) to an app on this machine's loopback at `upstream`.
export interface Route extends Resource<
  'Dev.Route',
  { readonly host: string; readonly upstream: number },
  { readonly url: string }
> {}

export const Route = Resource<Route>('Dev.Route');

class RouteError extends Schema.TaggedError<RouteError>()('RouteError', { message: Schema.String }) {}

const maxLabel = 63;

// FNV-1a, as hex: short, stable across machines, enough to keep two long names apart.
const fnv1a = (input: string) => {
  let hash = 0x811c9dc5;
  for (const char of input) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, '0');
};

/** A DNS label for `name`: lowercase letters, digits and dashes; past 63 characters, cut and suffixed with a hash. */
const hostLabel = (name: string) => {
  const label = name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '');
  if (label.length <= maxLabel) return label;
  const hash = fnv1a(name);
  return `${label.slice(0, maxLabel - hash.length - 1).replace(/-+$/, '')}-${hash}`;
};

const defaultBranches = new Set(['main', 'master']);

/** `<branch>.<project>.localhost`; `<project>.localhost` on the default branch; the worktree's folder when detached. */
const hostname = (project: string, branch: string | undefined) => {
  if (branch !== undefined && defaultBranches.has(branch)) return `${hostLabel(project)}.localhost`;
  const name = branch ?? repoRoot.split('/').at(-1) ?? project;
  return `${hostLabel(name)}.${hostLabel(project)}.localhost`;
};

/** The hostname for this worktree's checkout of `project`. */
export const worktreeHostname = (project: string) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const branch = yield* spawner
      .string(ChildProcess.make('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoRoot, stderr: 'ignore' }))
      .pipe(
        Effect.map((output) => output.trim()),
        Effect.orElseSucceed(() => 'HEAD'),
      );
    return hostname(project, branch === 'HEAD' || branch === '' ? undefined : branch);
  });

// Docker Desktop's and OrbStack's forward to the host refuses some of the hundreds of connections Vite's first page
// load opens at once (`connect: broken pipe`): a dial that failed sent nothing, so Caddy tries it again.
const site = (host: string, upstream: number) =>
  [`${host} {`, `\treverse_proxy ${upstreamHost}:${upstream} {`, '\t\tlb_try_duration 5s', '\t}', '}', ''].join('\n');

// One file per route, named after the resource's instance: whoever holds the instance owns the file, and two stages
// never write the same one.
export const routeProvider = Provider.effect(
  Route,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const file = (instanceId: string) => `${routesDir}/${instanceId}.caddy`;

    const reload = spawner
      .string(ChildProcess.make(reloadCommand[0], reloadCommand.slice(1), { stderr: 'pipe' }))
      .pipe(
        Effect.mapError(
          (error) => new RouteError({ message: `the proxy did not reload (docker logs dev-proxy): ${error.message}` }),
        ),
      );

    // Caddy refuses two sites with one host, and one refused file would fail every other stage's reload too.
    const claimedElsewhere = (host: string, own: string) =>
      fs.readDirectory(routesDir).pipe(
        Effect.flatMap((names) =>
          Effect.filter(
            names.filter((name) => name.endsWith('.caddy') && `${routesDir}/${name}` !== own),
            (name) =>
              fs.readFileString(`${routesDir}/${name}`).pipe(
                Effect.map((content) => content.startsWith(`${host} {`)),
                Effect.orElseSucceed(() => false),
              ),
          ),
        ),
      );

    return {
      // Every start: the proxy may have been recreated since, or the file removed.
      diff: everyDeploy,
      reconcile: Effect.fn('Route.reconcile')(function* ({ instanceId, news: { host, upstream } }) {
        const own = file(instanceId);
        yield* fs.makeDirectory(routesDir, { recursive: true });
        const others = yield* claimedElsewhere(host, own);
        if (others.length > 0)
          return yield* new RouteError({
            message: `${host} is routed by another checkout already (${routesDir}/${others.join(', ')}): stop it with \`pnpm dev down\` there, or remove the file if that checkout is gone`,
          });
        yield* fs.writeFileString(own, site(host, upstream));
        // A file Caddy refuses leaves the proxy as it was; taken out again, it cannot fail the other stages' reloads.
        yield* reload.pipe(Effect.tapError(() => fs.remove(own).pipe(Effect.ignore)));
        return { url: `https://${host}` };
      }),
      // Never fails `pnpm dev down`: without the proxy, the file only waits for it.
      delete: ({ instanceId }) =>
        fs.remove(file(instanceId), { force: true }).pipe(Effect.andThen(reload), Effect.ignore),
    };
  }),
);
