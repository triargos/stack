# AuthKit

Parts to build this app's login from. It is a starting point: change the code as you like.

|                | What it is                            | Declare (`packages/contract`) | Implement (`packages/modules`) |
| -------------- | ------------------------------------- | ----------------------------- | ------------------------------ |
| `AuthMethod`   | one way to prove who you are          | `.make`                       | `.layer`                       |
| `AuthPolicy`   | one rule about who gets in            | `.make`                       | `.layer`                       |
| `AuthFlow`     | the app's login: methods and policies | `.Service`                    | `.layer`                       |
| `AuthSessions` | who is logged in now                  | `.Service`                    | `.layer`                       |

`examples/` has each of them, compiled and tested: email code, Linear, authenticator app, text message, policies, sessions, and how they connect (`app-login.ts`). Copy from there.

```text
start    -> your start       sends the code, returns the challenge
         -> AuthKit          saves the challenge encrypted, sets the __Host-login cookie

confirm  -> AuthKit          finds the challenge, counts the try
         -> your confirm     compares, says who it is
         -> policies         in order; one that refuses ends the request with its error,
                             and the login stays open for another method
         -> your onSuccess   once: creates the user and the session
```

## Build a login

1. Declare the methods, policies, sessions and flow in `packages/contract/src/login/`, and export the files in its `package.json`.
2. Add the flow to `Api`: `HttpApi.make("api").add(…).addHttpApi(AppLogin.httpApi).prefix("/api")`. `prefix` stays last.
3. Write their layers in `packages/modules/src/login/`.
4. Connect them in the server. Put this in a `routes.ts` beside `main.ts`, so that a test can import it without starting the server:

```ts
const LoginLayer = Layer.mergeAll(AppLoginLayer, EmailLoginLayer, AllowedDomainsPolicyLayer).pipe(
  Layer.provideMerge(AppSessionsLayer),
  Layer.provide([AuthStorageLayer, DrizzleUsersLayer]),
)

const Controllers = Layer.mergeAll(HealthControllerLayer, AuthFlow.layerHttpApi(AppLogin, Api)).pipe(
  Layer.provide(LoginLayer),
)
```

A layer that is missing is a type error with its name, such as `PolicyLayer<"TwoFactor">`.

| From `@repo/modules`     |                                                                                                                   |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `auth-storage`           | `AuthStorageLayer`: sessions on Better Auth; started logins and counted tries on Postgres. Redis is a swap there. |
| `users`, `drizzle-users` | `Users`, on the `user` table. Add your own columns to it.                                                         |

The server needs `BASE_URL`, `SESSION_SECRET` and `DATABASE_URL`; `pnpm dev` sets them. The first one that starts also needs the right to create tables: Effect checks for `effect_persistence`, although a migration has made it.

## A method

```ts
export const EmailLogin = AuthMethod.make("Email", {
  start: { payload: Schema.Struct({ email: EmailAddress }), error: [EmailNotSentError] },
  confirm: { payload: Schema.Struct({ code: LoginCode }), error: [CodeInvalidError] },
})
```

- **The challenge** is what the server remembers between the two steps: the right code, or an OAuth `state` and PKCE verifier. The browser only has a cookie that points to it. So `confirm` works only in the browser that called `start`, for a link in an email too.
- `confirm` returns `{ email }`. Return only an address that the method or the provider has verified: whoever has it is that user.
- What else it found out goes in a `confirmation` schema. A policy reads it with `login.get(EmailLogin)`.
- **Policies run at `confirm`, not at `start`.** So a stranger can make the app send an email to any address, within the limits. If only some addresses may get one, check that in your `start`.
- **A method that sends something needs its own limit**, per address, with `RateLimiter.makeWithRateLimiter`. A stranger can use that limit up.
- **A second factor** has `secondFactor: true`. Its handlers read `CurrentLogin` and return nothing: it never logs anyone in alone. It needs a policy that asks for it (`TwoFactorPolicy`), and the page goes on with it when it gets that policy's error. Its `start` is optional: `sms-login.ts` has one, `authenticator-login.ts` has none.
- `EmailAddress` trims and lowercases what it decodes, so a policy can compare it.
- What a layer reads from `Config` it reads in `Layer.unwrap`, so that a missing setting stops the server when it starts.

## Protect an endpoint

```ts
export class AccountApi extends HttpApiGroup.make("account")
  .add(
    HttpApiEndpoint.get("me", "/me", { success: Me }),
    HttpApiEndpoint.post("deleteAccount", "/me/delete").middleware(RecentLoginPolicy.Require),
  )
  .middleware(AppSessions.RequireLogin) {}
```

`RequireLogin` gives the handler `CurrentUser`, which is your type, and `CurrentLogin`. `Require` checks any policy against the login of the session.

Other blocks, such as `example`, use `IdentityMiddleware` from `@repo/contract/identity`, which has a `CurrentUser` of its own. Until `apps/server/src/identity.ts` looks like this, they know nothing of your login:

```ts
const unauthenticated = () => UnauthenticatedHttpError.make({})

export const Identity = Layer.effect(
  IdentityMiddleware,
  Effect.gen(function* () {
    const sessions = yield* AppSessions

    const currentUser = Effect.gen(function* () {
      const session = yield* sessions.current
      const { user, login } = yield* Effect.fromOption(session, unauthenticated)
      const { at } = yield* Effect.fromOption(Array.last(login.confirmations), unauthenticated)

      return CurrentUser.of({ userId: user.id, email: user.email, name: user.name, loggedInAt: at })
    })

    return IdentityMiddleware.of((endpoint) =>
      Effect.provideServiceEffect(endpoint, CurrentUser, currentUser),
    )
  }),
)
```

## In the browser

`AuthFlow.layerHttpApiClient(AppLogin)` gives `login.Email.start({ email })` and `login.Email.confirm({ code })`, with every error typed. In `effect/ui`, use the endpoints as any other: `group: "Login.Email", endpoint: "confirm"`. For RPC there are `layerRpc` and `layerRpcClient`.

| Error               | Status | Show                                   |
| ------------------- | ------ | -------------------------------------- |
| `NotLoggedInError`  | 401    | the login, then send the request again |
| `LoginExpiredError` | 410    | start again                            |
| `TooManyTriesError` | 429    | `retryAfter`                           |

A 401 always means "log in, then ask again". So no error within a login may be one: give yours a 403 or 422.

## Limits

They are in `src/limits.ts`, always on: 30 starts per network and 5 confirms per started login in 15 minutes, and 20 second factors per person a day. Right codes count too, because a try is counted before the code is looked at.

## Test it

`packages/modules/test/auth-storage.test.ts` logs in over HTTP on the real database: copy its `AppFetchLayer` and `openBrowser`. Three things to keep from it:

- An `https://` URL: the cookies are `Secure`, and over `http://` the test's browser drops them, which looks like a `LoginExpiredError`.
- A network of its own for each run: the limit per network is in the database, and outlives the run.
- `excludeTestServices: true`: the database does not follow the test clock.

## What it does not do

- Turn on an authenticator app, register a passkey, or make recovery codes: that happens while logged in, and AuthKit has no part for it yet.
- Refuse requests from other sites: the server's `security.ts` does.
