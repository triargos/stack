# AuthKit

Parts to build this app's login from. It is a starting point: change the code as you like.

|              | What it is                            | Declare (`packages/contract`) | Implement (`packages/modules`) |
| ------------ | ------------------------------------- | ----------------------------- | ------------------------------ |
| `AuthMethod` | one way to prove who you are          | `.make`, `.secondFactor`      | `.layer`, `.secondFactorLayer` |
| `AuthPolicy` | one rule about who gets in            | `.make`                       | `.layer`                       |
| `AuthFlow`   | the app's login: methods and policies | `.Service`                    | `Layer.effect`                 |

`examples/` has each of them, compiled and tested: email code, GitHub, Linear, authenticator app, policies, sessions, and how they connect (`login-service.ts`). Copy from there.

```text
start    -> your start       sends the code, returns the challenge
         -> AuthKit          creates the LoginProcess, sets the __Host-login cookie

confirm  -> AuthKit          takes one of the five tries
         -> your confirm     compares, says who it is
         -> AuthKit          adds Authenticated
         -> policies         in order; one that refuses ends the request with its error,
                             and the login stays open for another method
         -> AuthKit          adds SessionCreated
         -> your onSuccess   once: creates the user and the session
```

## What the app has already

| In `@repo/contract` |                                                                            |
| ------------------- | -------------------------------------------------------------------------- |
| `identity`          | `CurrentUser`, and `IdentityMiddleware` for an endpoint that needs a login |
| `login-policies`    | the policies below                                                         |

| In `@repo/modules`                               |                                                                                                       |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `session-service`, `better-auth-session-service` | sessions, on Better Auth                                                                              |
| `user-service`                                   | users                                                                                                 |
| `login-policy-layers`, `identity-layer`          | the layers of the contract                                                                            |
| `src/login/infrastructure/`                      | `DrizzleLoginProcessRepositoryLayer` and `PostgresRateLimiterLayer`: logins and limits, in PostgreSQL |

| Policy                | Lets in                                                    |
| --------------------- | ---------------------------------------------------------- |
| `AllowedDomainPolicy` | the email domains in `LOGIN_EMAIL_DOMAINS`                 |
| `RegistrationPolicy`  | users, and with `REGISTRATION=open` everyone else          |
| `SameUserPolicy`      | in a browser that is logged in, only the same user         |
| `RecentLoginPolicy`   | who logged in within ten minutes, for a sensitive endpoint |

The `two-factor` block adds `TwoFactorLogin` and `TwoFactorPolicy`. The `login` block is a login made of all this: read it first if you have it.

## Build a login

1. Declare it in `packages/contract/src/login/login-service.ts`, and export the file in `package.json`:

```ts
export class LoginService extends AuthFlow.Service<LoginService>()("LoginService", {
  methods: [LinearLogin],
  policies: [SameUserPolicy, AllowedDomainPolicy, RegistrationPolicy],
}) {}
```

2. Add its endpoints to `Api`: `.add(…, ...LoginService.groups)`. `prefix` stays last.
3. Say in `packages/modules/src/login/` what a login leads to:

```ts
export const LoginServiceLayer = Layer.effect(
  LoginService,
  Effect.gen(function* () {
    const users = yield* UserService
    const sessions = yield* SessionService

    return {
      onSuccess: Effect.fnUntraced(function* (login) {
        const { id: userId } = yield* users.findOrCreate(login.email)
        yield* sessions.create({ userId, login })
      }),
    }
  }),
)
```

4. Add `AuthFlow.layerHttpApi(LoginService, Api)` to the server's `Controllers`, with the layers of the flow, its methods and policies, `DrizzleLoginProcessRepositoryLayer` and `PostgresRateLimiterLayer`. One that is missing is a type error with its name, such as `PolicyLayer<"Registration">`.

The server needs `BASE_URL`, `DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `LOGIN_EMAIL_DOMAINS` and `REGISTRATION`; `pnpm dev` sets them.

## A method

```ts
export const EmailLogin = AuthMethod.make("Email", {
  start: { payload: Schema.Struct({ email: EmailAddress }), error: [EmailNotSentError] },
  confirm: { payload: Schema.Struct({ code: LoginCode }), error: [CodeInvalidError] },
})
```

```ts
const EmailChallenge = Schema.Struct({ email: EmailAddress, code: LoginCode })

export const EmailLoginLayer = AuthMethod.layer(
  EmailLogin,
  EmailChallenge,
  Effect.gen(function* () {
    const emails = yield* EmailService

    return {
      start: Effect.fnUntraced(function* ({ email }) {
        const code = yield* createLoginCode
        yield* emails.sendCode(email, code)

        return { challenge: { email, code } }
      }),
      confirm: ({ code }, challenge) =>
        code === challenge.code ? Effect.succeed({ email: challenge.email }) : CodeInvalidError.make({}),
    } satisfies AuthMethod.Handlers<typeof EmailLogin, typeof EmailChallenge>
  }),
)
```

- **Get services and config in the outer Effect.** It runs once, when the server starts, so a missing setting stops the server and not a login. The handlers can use only the request, and in a second factor `CurrentLogin`.
- `AuthMethod.Handlers`, and `AuthMethod.SecondFactorHandlers` for a second factor, are the types of what it returns.

- **The challenge** is what the server remembers between the two steps: the right code, or an OAuth `state` and PKCE verifier. Any schema will do, with dates too: AuthKit turns it into JSON to save it, and back to read it. The browser only has a cookie that points to it. So `confirm` works only in the browser that called `start`, for a link in an email too.
- `confirm` returns `{ email }`. Return only an address that the method or the provider has verified: whoever has it is that user.
- What else it found out goes in a `details` schema, which can be any struct, and only what that declares is saved. A policy reads it with `yield* findAuthentication(login, LinearLogin)`.
- **Policies run at `confirm`, not at `start`.** So a stranger can make the app send an email to any address, within the limits. If only some addresses may get one, check it in your `start` too, as the `login` block does with `requireAllowedDomain`.
- **A method that sends something needs its own two limits**, with `RateLimiter.makeWithRateLimiter`: a low one per address and network (`getClientNetwork`), and a higher one per address. With only the second, one stranger could use it up, and lock the person out.
- **A second factor** is an `AuthMethod.secondFactor`. It has only a `confirm`, which reads `CurrentLogin` and returns nothing: it never logs anyone in alone. It needs a policy that asks for it, and the page goes on with it when it gets that policy's error.
- `EmailAddress` trims and lowercases what it decodes, so a policy can compare it.

## A login at another service

GitHub, Google, Linear and the like are an `OAuthLogin`. What is special about each comes from Better Auth's `better-auth/social-providers`; AuthKit keeps the `state` and the PKCE verifier, and runs the policies.

```ts
export const GithubLogin = OAuthLogin.make("Github", { title: "GitHub" })
```

```ts
export const GithubLoginLayer = OAuthLogin.layer(GithubLogin, {
  provider: OAuthLogin.credentials("GITHUB").pipe(Config.map(github)),
  identify: OAuthLogin.verifiedEmail,
}).pipe(Layer.provide(SecureRandom.layerWebCrypto))
```

Add it to the flow's `methods` and its layer to the others. The `login-page` block then has a button for it. The logos of GitHub and Linear are in its `oauth-logo.ts`; a login without one there shows its name alone. At GitHub, register `${BASE_URL}/login/github` as the callback URL. `credentials("GITHUB")` reads `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

In development, `layerDevelopment` stands in for the provider: the same login with the same policies, for one user and without credentials. Choose by `APP_ENVIRONMENT`, so that production never has it:

```ts
const layers = {
  development: OAuthLogin.layerDevelopment(GithubLogin, { email: "dev@example.com" }),
  production: OAuthLogin.layer(GithubLogin, { … }),
}

export const GithubLoginLayer = AppEnvironment.pipe(
  Effect.map((environment) => layers[environment]),
  Layer.unwrap,
  Layer.provide(SecureRandom.layerWebCrypto),
)
```

- **`identify` says whose login it is.** `verifiedEmail` takes the address if the provider says that it is verified, and refuses the login if not.
- **Some providers never say so**, Linear among them. Then write an `identify` of your own, and a policy that makes the address safe to trust: `examples/linear-login.ts` lets in one workspace only.
- GitHub answers with the user's public address, or else the primary one. That may be a private one, which `AllowedDomainPolicy` refuses.
- Write the provider with `.pipe(Config.map(…))`, as above: as an argument of `Effect.map`, `identify` loses its types.
- A provider that sends the browser back with a POST, such as Apple, does not work with this.

## A policy

```ts
export const TwoFactorPolicyLayer = AuthPolicy.layer(
  TwoFactorPolicy,
  Effect.gen(function* () {
    const twoFactor = yield* TwoFactorService

    return Effect.fnUntraced(function* (login) {
      const isEnabled = yield* twoFactor.isEnabled(login.email)
      const isMissing = isEnabled && !hasAuthenticatedWith(login, TwoFactorLogin)

      return yield* isMissing ? TwoFactorRequiredError.make({}) : Effect.void
    })
  }),
)
```

It gets the login so far. One that needs no services is `Effect.succeed((login) => …)`. When it refuses, its error goes to the browser and the login stays open for another method.

## What is saved

A `LoginProcess` is how far one login got. Steps are only added:

```json
[
  { "_tag": "Authenticated", "method": "Email", "email": "ada@example.com", "details": {}, "at": "…" },
  { "_tag": "SessionCreated", "at": "…" }
]
```

`SessionCreated` is added just before `onSuccess` runs, so that two requests cannot both create a session.

They are in the `login_process` table, with the challenge encrypted. The app deletes them after 30 days, because they hold email addresses. `LoginProcessRepository` is a port with three methods: write another layer for another store.

## Protect an endpoint

```ts
export class AccountApi extends HttpApiGroup.make("account")
  .add(
    HttpApiEndpoint.get("me", "/me", { success: Me }),
    HttpApiEndpoint.post("deleteAccount", "/me/delete").middleware(RecentLoginPolicy.Require),
  )
  .middleware(IdentityMiddleware) {}
```

`IdentityMiddleware` gives the handler `CurrentUser`, which is your type, and `CurrentLogin`. `Require` checks any policy against the login of the session.

### Confirm that it's you

`RecentLoginPolicy` asks for a login within the last ten minutes, and any login of the flow gives one: a code, GitHub, or one you add later. There is no second way to log in to build. Two policies of the flow make it safe:

- `SameUserPolicy`: logging in again never changes who is logged in. Without it, a browser that is logged in to GitHub as another user would turn into them.
- `TwoFactorPolicy`: who has two-factor authentication on enters its code here too.

A provider may send the browser straight back without asking anything, so GitHub alone shows that this browser is logged in to the right account, not that the right person sits there. The same goes for an emailed code and an open mailbox. What must be safe on a computer left open needs two-factor authentication.

## In the browser

The login's endpoints are part of `Api`, so the app's `HttpApiClient` has them, with every error typed: `api["Login.Email"].confirm({ payload: { code } })`. In `effect/ui`: `group: "Login.Email", endpoint: "confirm"`.

| Error                    | Status | Show           |
| ------------------------ | ------ | -------------- |
| `NotLoggedInError`       | 401    | the login page |
| `LoginExpiredError`      | 410    | start again    |
| `RateLimitExceededError` | 429    | `retryAfter`   |

Every error has a `message` that a page can show.

A 401 always means "log in first". So no error within a login may be one: give yours a 403 or 422.

## Limits

Always on:

- Five attempts and 15 minutes for the first factor, and again for the second. Then the login is over, and the person starts again.
- 300 starts per network in 15 minutes, as an office can be one network, and 20 second factors per person a day (`src/login-rate-limits.ts`).

The tries are counted by the rate limiter, and not in the `LoginProcess`, so that a refused one stores nothing. Right codes count too, because a try is counted before the code is looked at.

## Test it

`packages/modules/test/auth-kit.test.ts` logs in over HTTP on the real database: copy its `AppFetchLayer` and `openBrowser`. Two things to keep from it:

- An `https://` URL: the cookies are `Secure`, and over `http://` the test's browser drops them, which looks like a `LoginExpiredError`.
- A network of its own for each run: the limit per network is in the database, and outlives the run.

## What it leaves to the app

- Turning on an authenticator app or registering a passkey: ordinary endpoints for someone who is logged in, behind `RecentLoginPolicy.Require`. The `two-factor` block has them for an authenticator app.
- Refusing requests from other sites: the server's `security.ts` does.
