import * as Docker from '@alchemy.run/docker';
import type { InputProps } from 'alchemy/Input';
import * as Output from 'alchemy/Output';
import * as Effect from 'effect/Effect';

import { HostPort } from './host-port.ts';

// Not Docker Hub: it limits anonymous pulls per IP, which a cloud session's shared address runs into.
export const library = (image: string) => `public.ecr.aws/docker/library/${image}`;

// A server in Docker: its data in a volume, its port on loopback. `name` resolves only once it is up (`docker.ts`).
export const container = (
  kind: string,
  props: Pick<InputProps<Docker.ContainerProps>, 'environment' | 'command'> & {
    readonly image: string;
    readonly internalPort: number;
    readonly dataPath: string;
    readonly healthcheck?: ReadonlyArray<string>;
  },
) =>
  Effect.gen(function* () {
    const port = yield* HostPort('Port');
    const data = yield* Docker.Volume(`${kind}-data`);
    const created = yield* Docker.Container(kind, {
      image: props.image,
      ...(props.environment && { environment: props.environment }),
      ...(props.command && { command: props.command }),
      volumes: [{ hostPath: data.name, containerPath: props.dataPath }],
      ports: [{ external: port.port.pipe(Output.map((port) => `127.0.0.1:${port}`)), internal: props.internalPort }],
      ...(props.healthcheck && {
        healthcheck: {
          cmd: ['CMD', ...props.healthcheck],
          interval: '1 second',
          startPeriod: '60 seconds',
          startInterval: '250 millis',
          retries: 30,
        },
      }),
      // No restart policy: `pnpm dev` starts it (`containerProvider`), and a stopped stage stays stopped.
      start: true,
    });
    return { name: created.name, port: port.port };
  });
