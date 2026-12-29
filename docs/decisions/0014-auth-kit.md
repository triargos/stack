# 0014 AuthKit
Status: adopted. The `login` block (0012) is built on it.

## What it is
`server/:auth-kit` gives an app the parts of a login, as code it owns: `AuthMethod`, `AuthPolicy`, `AuthFlow` and `AuthSessions` in `packages/auth-kit`. It is a starting point, not a library. Its README says how to use it.

The block also has what every login needs, whatever its methods: `SessionService`, which is the app's identity, `UserService`, and the policies `AllowedDomain`, `Registration` and `RecentLogin`.

## Declared, then implemented
- Every part is declared with its schemas and errors, like an `HttpApiEndpoint`, and implemented in a layer. The browser imports the declaration only. A missing layer does not compile.
- A flow makes the endpoints for the app's `Api` from the declarations. Their client is Effect's `HttpApiClient`, as for any other endpoint.
- A method knows only its own proof. `start` returns a **challenge**, which the server keeps encrypted; `confirm` compares and says who it is.
- Policies run in order after each confirmation. One that refuses leaves the login open, so "log in, then prove a second factor" is an ordinary refused policy and not a state.
- `secondFactor: true` is part of a method's type: it never logs anyone in alone, and its handlers know who is logging in.
- The same policy guards an endpoint, checked against the session: `.middleware(RecentLoginPolicy.Require)`.

## What cannot be forgotten
Expiry, one session per confirmed login, counting a try before the code is looked at, a new session at every login, and the limits are AuthKit's and always on. What a method sends is its own to limit.

## Storage is ports
| Holds | Port | Default | Swap |
| --- | --- | --- | --- |
| started logins | Effect's `BackingPersistence` | `Persistence.layerSql` | `Persistence.layerRedis` |
| counted tries | Effect's `RateLimiterStore` | `PostgresRateLimiterStoreLayer` | `RateLimiter.layerStoreRedis({})` |
| sessions | `SessionStore` | Better Auth | write a layer |

- Effect has no SQL store for its rate limiter, so that one is ours: one statement per take, fixed windows only.
- Our migration makes `effect_persistence`, although Effect would: `create table if not exists` fails when several servers start at once on an empty database.
- The session holds the confirmed login as JSON, so a policy can ask later how and when someone logged in.
- Better Auth stays for the sessions, and for being an OAuth provider later (0007).

## What it costs
- Right codes count too: 20 second factors per person a day.
- What a logged-in person sets up, such as an authenticator app or a passkey, is not its business: that is ordinary application code, as in the `two-factor` block.

## How it is checked
`packages/auth-kit/test` over HTTP in memory; `packages/db/test/postgres-rate-limiter-store.test.ts`, whose window tests also run on Effect's own store; `packages/modules/test/auth-storage.test.ts` on PostgreSQL and Better Auth, with parallel confirms and guesses; `pnpm verify` in an app of its own.
