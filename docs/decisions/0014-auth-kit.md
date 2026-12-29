# 0014 AuthKit
Status: adopted

## What it is
`server/:auth-kit` gives an app the parts of a login, as code it owns: `AuthMethod`, `AuthPolicy`, `AuthFlow` and `AuthSessions` in `packages/auth-kit`. It is a starting point, not a library. Its README says how to use it.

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
Started logins are in Effect's `BackingPersistence`, counted tries in its `RateLimiterStore`, and sessions in the kit's own `SessionStore`. The kit picks no database.

The session holds the confirmed login as JSON, so a policy can ask later how and when someone logged in.

## What it costs
- Right codes count too: 20 second factors per person a day.
- What a logged-in person sets up, such as an authenticator app or a passkey, is not its business: that is ordinary application code.

## How it is checked
`packages/auth-kit/test`, over HTTP in memory; `pnpm verify` in an app of its own.
