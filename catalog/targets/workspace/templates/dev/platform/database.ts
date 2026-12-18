import { isResolved } from 'alchemy/Diff';
import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';
import pg from 'pg';

// One database on a PostgreSQL server, created when it is missing: empty, or as a copy of `template`. `created` changes
// only when it is created, so a `Command.Exec` that reads it (migrate, seed) runs again for a new database and stays
// put for one it already ran on. Nothing is deleted: the data lives in the server's volume.
export interface Database extends Resource<
  'Dev.Database',
  {
    readonly url: Redacted.Redacted<string>;
    // Another database on the same server, copied when this one is created.
    readonly template?: string | undefined;
  },
  { readonly url: Redacted.Redacted<string>; readonly created: string }
> {}

export const Database = Resource<Database>('Dev.Database');

class DatabaseError extends Schema.TaggedError<DatabaseError>()('DatabaseError', { message: Schema.String }) {}

const nameOf = (url: Redacted.Redacted<string>) => decodeURIComponent(new URL(Redacted.value(url)).pathname.slice(1));

/** The URL of another database on the same server: `…/app` → `…/<name>`. */
export const databaseUrl = (url: Redacted.Redacted<string>, name: string) => {
  const parsed = new URL(Redacted.value(url));
  parsed.pathname = `/${encodeURIComponent(name)}`;
  return Redacted.make(parsed.toString());
};

// CREATE and DROP DATABASE cannot run inside the database they name: these run in the server's `postgres` database.
const onServer = <A>(url: Redacted.Redacted<string>, what: string, run: (client: pg.Client) => Promise<A>) =>
  Effect.acquireUseRelease(
    Effect.tryPromise({
      try: async () => {
        const client = new pg.Client({ connectionString: Redacted.value(databaseUrl(url, 'postgres')) });
        await client.connect();
        return client;
      },
      catch: (cause) => new DatabaseError({ message: `connect to PostgreSQL: ${String(cause)}` }),
    }),
    (client) =>
      Effect.tryPromise({
        try: () => run(client),
        catch: (cause) => new DatabaseError({ message: `${what}: ${String(cause)}` }),
      }),
    (client) => Effect.promise(() => client.end()),
  );

const exists = (url: Redacted.Redacted<string>) =>
  onServer(url, 'look up the database', (client) =>
    client.query('SELECT 1 FROM pg_database WHERE datname = $1', [nameOf(url)]).then(({ rowCount }) => rowCount === 1),
  );

const create = (url: Redacted.Redacted<string>, template: string | undefined) =>
  onServer(url, `create ${nameOf(url)}`, (client) =>
    client.query(
      `CREATE DATABASE ${client.escapeIdentifier(nameOf(url))}${template === undefined ? '' : ` TEMPLATE ${client.escapeIdentifier(template)}`}`,
    ),
  );

/** Replaces the database with a fresh copy of `template` (0.1 s), ending the connections it has. */
export const restore = Effect.fn('Database.restore')(function* (url: Redacted.Redacted<string>, template: string) {
  yield* onServer(url, `drop ${nameOf(url)}`, (client) =>
    client.query(`DROP DATABASE IF EXISTS ${client.escapeIdentifier(nameOf(url))} WITH (FORCE)`),
  );
  yield* create(url, template);
});

export const databaseProvider = Provider.effect(
  Database,
  Effect.succeed({
    // A database dropped behind the stage's state is created again: the check runs on every start.
    diff: Effect.fn('Database.diff')(function* ({ news, output }) {
      if (output === undefined || !isResolved(news)) return undefined;
      return (yield* exists(news.url)) ? undefined : { action: 'update' as const };
    }),
    reconcile: Effect.fn('Database.reconcile')(function* ({ news: { url, template }, output }) {
      const now = yield* Effect.map(DateTime.now, (value) => DateTime.formatIso(value));
      // One that exists without a recorded `created` (a stage from before it had one) counts as new.
      if (yield* exists(url)) return { url, created: output?.created ?? now };
      yield* create(url, template);
      return { url, created: now };
    }),
    delete: () => Effect.void,
  }),
);
