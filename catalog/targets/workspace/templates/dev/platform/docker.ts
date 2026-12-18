import * as Docker from '@alchemy.run/docker';
import { isResolved } from 'alchemy/Diff';
import * as Provider from 'alchemy/Provider';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Match from 'effect/Match';
import * as Option from 'effect/Option';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';

class UnhealthyError extends Schema.TaggedError<UnhealthyError>()('UnhealthyError', { message: Schema.String }) {}

class StartingError extends Schema.TaggedError<StartingError>()('StartingError', { message: Schema.String }) {}

// What a container is, as far as its dependents care. Up: running and, with a healthcheck, healthy.
type Liveness = Data.TaggedEnum<{
  Up: {};
  Starting: {};
  Unhealthy: {};
  Down: { readonly status: Docker.Docker.ContainerStatus };
}>;
const Liveness = Data.taggedEnum<Liveness>();

const liveness = (state: Docker.Docker.Container['State']): Liveness =>
  Match.value(state).pipe(
    Match.when({ Status: (status) => status !== 'running' }, ({ Status }) => Liveness.Down({ status: Status })),
    Match.when({ Health: { Status: 'unhealthy' } }, () => Liveness.Unhealthy()),
    Match.when({ Health: { Status: 'starting' } }, () => Liveness.Starting()),
    Match.orElse(() => Liveness.Up()),
  );

const isUp = Liveness.$is('Up');

// `Docker.Container` as `docker compose up --wait` runs a service: Alchemy, not Docker's restart policy, starts it on
// every `pnpm dev`, and its outputs resolve only once it is up, so whatever reads them waits for it. Alchemy's own
// provider ignores a stopped container (its diff only notices a missing one) and never waits for the healthcheck.
export const containerProvider = Provider.effect(
  Docker.Container,
  Effect.gen(function* () {
    const upstream = yield* Docker.Container.Provider;
    const docker = yield* Docker.Docker;

    const inspect = (containerName: string, context: string | undefined) =>
      Effect.map(docker.container.inspect(containerName, context), ({ State }) => liveness(State));

    const waitUntilUp = Effect.fn('Container.waitUntilUp')(function* ({
      containerName,
      context,
    }: {
      readonly containerName: string;
      readonly context: string | undefined;
    }) {
      yield* inspect(containerName, context).pipe(
        Effect.flatMap(
          Liveness.$match({
            Up: () => Effect.succeed(true),
            Starting: () => Effect.succeed(false),
            Unhealthy: () =>
              Effect.fail(
                new UnhealthyError({ message: `${containerName} is unhealthy: docker inspect ${containerName}` }),
              ),
            Down: ({ status }) =>
              Effect.fail(
                new UnhealthyError({ message: `${containerName} is ${status}: docker logs ${containerName}` }),
              ),
          }),
        ),
        Effect.repeat({ until: (up) => up, schedule: Schedule.spaced('250 millis') }),
        Effect.timeoutOrElse({
          duration: '60 seconds',
          orElse: () =>
            Effect.fail(
              new StartingError({
                message: `${containerName} is not healthy after 60 s: docker inspect ${containerName}`,
              }),
            ),
        }),
      );
    });

    return {
      ...upstream,
      diff: (args) =>
        Effect.gen(function* () {
          const plan = yield* upstream.diff!(args);
          const { news, output } = args;
          if (plan !== undefined || output === undefined || !isResolved(news) || !news.start) return plan;
          // A failed inspect is no reason to update: upstream's diff inspected the same container a moment ago.
          const live = yield* inspect(output.name, Docker.dockerContextName(news.context)).pipe(Effect.option);
          return Option.exists(live, (state) => !isUp(state)) ? { action: 'update' as const } : undefined;
        }),
      reconcile: (args) =>
        Effect.tap(upstream.reconcile(args), (container) =>
          args.news.start
            ? waitUntilUp({ containerName: container.name, context: Docker.dockerContextName(args.news.context) })
            : Effect.void,
        ),
    };
  }),
).pipe(Layer.provide(Docker.ContainerProvider()));

// Every Docker provider Alchemy ships, `Docker.Container` replaced by `containerProvider`.
export const dockerProviders = containerProvider.pipe(Layer.provideMerge(Docker.providers()));
