import * as NodeSocketServer from '@effect/platform-node/NodeSocketServer';

import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import * as Effect from 'effect/Effect';
import * as HashSet from 'effect/HashSet';
import * as EffectRandom from 'effect/Random';
import * as Ref from 'effect/Ref';
import * as Schema from 'effect/Schema';

export interface HostPort extends Resource<'Dev.HostPort', Record<string, never>, { readonly port: number }> {}

export const HostPort = Resource<HostPort>('Dev.HostPort');

// Both hosts, one after the other: macOS lets a loopback and a wildcard listener share a port, Linux does not.
const isFree = (port: number) =>
  Effect.forEach(
    ['127.0.0.1', '0.0.0.0'],
    (host) => NodeSocketServer.make({ host, port, exclusive: true }).pipe(Effect.scoped),
    { concurrency: 1, discard: true },
  ).pipe(
    Effect.as(true),
    Effect.catchTag('SocketServerError', () => Effect.succeed(false)),
  );

class PortTakenError extends Schema.TaggedError<PortTakenError>()('PortTakenError', { port: Schema.Number }) {}

class NoFreePortError extends Schema.TaggedError<NoFreePortError>()('NoFreePortError', { message: Schema.String }) {}

export const hostPortProvider = Provider.effect(
  HostPort,
  Effect.gen(function* () {
    // Two ports drawn in one run must not collide, though neither listens yet.
    const drawn = yield* Ref.make(HashSet.empty<number>());

    // Below both ephemeral ranges (Linux 32768+, macOS 49152+), above common dev server ports.
    const draw = Effect.gen(function* () {
      const port = yield* EffectRandom.nextIntBetween(20_000, 32_767);
      // Reserved before the probe, so concurrent reconciles never both take it.
      const reserved = yield* Ref.modify(drawn, (ports) =>
        HashSet.has(ports, port) ? [false, ports] : [true, HashSet.add(ports, port)],
      );
      if (!reserved || !(yield* isFree(port))) return yield* new PortTakenError({ port });
      return port;
    }).pipe(
      Effect.retry({ times: 49 }),
      Effect.mapError(() => new NoFreePortError({ message: 'no free port in 20000–32767 after 50 draws' })),
    );

    return {
      // A stored port stays: the stage drew it free. If something else took it while the stage was down, the container
      // fails to publish it and `pnpm dev down` draws again.
      reconcile: ({ output }) => (output ? Effect.succeed(output) : Effect.map(draw, (port) => ({ port }))),
      delete: () => Effect.void,
      read: ({ output }) => Effect.succeed(output),
    };
  }),
);
