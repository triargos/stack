import * as Namespace from 'alchemy/Namespace';
import * as Output from 'alchemy/Output';
import * as Random from 'alchemy/Random';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';

import { container, library } from './container.ts';

export class Postgres extends Context.Service<Postgres, { readonly url: Output.Output<Redacted.Redacted<string>> }>()(
  'dev/Postgres',
) {}

const user = 'postgres';

export const PostgresDocker = ({ version, database }: { readonly version: number; readonly database: string }) =>
  Layer.effect(
    Postgres,
    Effect.gen(function* () {
      const password = yield* Random.Random('Password', { bytes: 24 });
      const { name, port } = yield* container('postgres', {
        image: library(`postgres:${version}-alpine`),
        internalPort: 5432,
        // PostgreSQL 18's image keeps its cluster in a versioned directory below this.
        dataPath: '/var/lib/postgresql',
        // No `POSTGRES_DB`: the image would create `database` empty, and the stack's `Database` finds an existing one
        // and never copies its template into it.
        environment: { POSTGRES_PASSWORD: password.text },
        // Over TCP: during the first start the image's init server listens on its socket only.
        healthcheck: ['pg_isready', '-h', '127.0.0.1', '-U', user, '-d', 'postgres'],
      });
      // Names `database` before it exists: the stack creates it (`Database`).
      return {
        url: Output.all(name, port, password.text).pipe(
          Output.map(([, port, password]) =>
            Redacted.make(`postgresql://${user}:${Redacted.value(password)}@127.0.0.1:${port}/${database}`),
          ),
        ),
      };
    }).pipe(Namespace.push('postgres')),
  );
