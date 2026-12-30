# AuthKit

Parts to build this app's login from. It is a starting point: change the code as you like.

|              | What it is                            | Declare (`packages/contract`) | Implement (`packages/modules`) |
| ------------ | ------------------------------------- | ----------------------------- | ------------------------------ |
| `AuthMethod` | one way to prove who you are          | `.make`, `.secondFactor`      | `.layer`, `.secondFactorLayer` |
| `AuthPolicy` | one rule about who gets in            | `.make`                       | `.layer`                       |
| `AuthFlow`   | the app's login: methods and policies | `.Service`                    | `Layer.effect`                 |

`examples/` has each of them, compiled and tested: email code, Linear, authenticator app, policies, sessions, and how they connect (`login-service.ts`). Copy from there.

```text
start    -> your start       sends the code, returns the challenge
         -> AuthKit          creates the LoginProcess, sets the __Host-login cookie

confirm  -> AuthKit          adds AuthenticationAttempted
         -> your confirm     compares, says who it is
         -> AuthKit          adds Authenticated
         -> policies         in order; one that refuses ends the request with its error,
                             and the login stays open for another method
         -> AuthKit          adds SessionCreated
         -> your onSuccess   once: creates the user and the session
```

## Build a login

1. Declare it in `packages/contract/src/login/login-service.ts`, and export the file in `package.json`:

```ts
export class LoginService extends AuthFlow.Service<LoginService>()("LoginService", {
  methods: [LinearLogin],
  policies: [AllowedDomainPolicy],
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

4. Add `AuthFlow.layerHttpApi(LoginService, Api)` to the server's `Controllers`, with the layers of the flow, its methods and policies, a `LoginProcessRepository` and Effect's `RateLimiter`. `UserService` and `SessionService` are the app's own. One that is missing is a type error with its name, such as `PolicyLayer<"AllowedDomain">`.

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
        code === challenge.code
          ? Effect.succeed({ email: challenge.email })
          : Effect.fail(CodeInvalidError.make({})),
    } satisfies AuthMethod.Handlers<typeof EmailLogin, typeof EmailChallenge>
  }),
)
```

- **Get services and config in the outer Effect.** It runs once, when the server starts, so a missing setting stops the server and not a login. The handlers can use only the request, and in a second factor `CurrentLogin`.
- `AuthMethod.Handlers`, and `AuthMethod.SecondFactorHandlers` for a second factor, are the types of what it returns.

- **The challenge** is what the server remembers between the two steps: the right code, or an OAuth `state` and PKCE verifier. Any schema will do, with dates too: AuthKit turns it into JSON to save it, and back to read it. The browser only has a cookie that points to it. So `confirm` works only in the browser that called `start`, for a link in an email too.
- `confirm` returns `{ email }`. Return only an address that the method or the provider has verified: whoever has it is that user.
- What else it found out goes in a `details` schema, which can be any struct, and only what that declares is saved. A policy reads it with `yield* findAuthentication(login, LinearLogin)`.
- **Policies run at `confirm`, not at `start`.** So a stranger can make the app send an email to any address, within the limits. If only some addresses may get one, check that in your `start`.
- **A method that sends something needs its own two limits**, with `RateLimiter.makeWithRateLimiter`: a low one per address and network (`getClientNetwork`), and a higher one per address. With only the second, one stranger could use it up, and lock the person out.
- **A second factor** is an `AuthMethod.secondFactor`. It has only a `confirm`, which reads `CurrentLogin` and returns nothing: it never logs anyone in alone. It needs a policy that asks for it, and the page goes on with it when it gets that policy's error.
- `EmailAddress` trims and lowercases what it decodes, so a policy can compare it.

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

A `LoginProcess` is everything that happened in one login. Steps are only added:

```json
[
  { "_tag": "AuthenticationAttempted", "method": "Email", "at": "…" },
  { "_tag": "Authenticated", "method": "Email", "email": "ada@example.com", "details": {}, "at": "…" },
  { "_tag": "SessionCreated", "at": "…" }
]
```

`SessionCreated` is added just before `onSuccess` runs, so that two requests cannot both create a session.

`LoginProcessRepository` is a port with two methods. `test/memory-login-process-repository.ts` keeps them in memory. One for a database encrypts the `challenge`, which holds the login code, and adds a step in one statement.

## Protect an endpoint

```ts
export class AccountApi extends HttpApiGroup.make("account")
  .add(
    HttpApiEndpoint.get("me", "/me", { success: Me }),
    HttpApiEndpoint.post("deleteAccount", "/me/delete").middleware(RecentLoginPolicy.Require),
  )
  .middleware(RequireLogin) {}
```

`RequireLogin` gives the handler `CurrentUser`, which is your type, and `CurrentLogin`: see `examples/session-service.ts`. `Require` checks any policy against the login of the session.

## In the browser

The login's endpoints are part of `Api`, so the app's `HttpApiClient` has them, with every error typed: `api["Login.Email"].confirm({ payload: { code } })`. In `effect/ui`: `group: "Login.Email", endpoint: "confirm"`.

| Error                    | Status | Show                                   |
| ------------------------ | ------ | -------------------------------------- |
| `NotLoggedInError`       | 401    | the login, then send the request again |
| `LoginExpiredError`      | 410    | start again                            |
| `RateLimitExceededError` | 429    | `retryAfter`                           |

Every error has a `message` that a page can show.

A 401 always means "log in, then ask again". So no error within a login may be one: give yours a 403 or 422.

## Limits

Always on:

- Five attempts and 15 minutes for the first factor, and again for the second. Then the login is over, and the person starts again.
- 300 starts per network in 15 minutes, as an office can be one network, and 20 second factors per person a day (`src/login-rate-limits.ts`).

Right codes count too, because an attempt is counted before the code is looked at.

## Test it

`test/app.ts` has a whole app in memory, with browsers that keep their cookies: copy from there. Keep its `https://` URL: the cookies are `Secure`, and over `http://` the test's browser drops them, which looks like a `LoginExpiredError`.

## What it leaves to the app

- Turning on an authenticator app or registering a passkey: ordinary endpoints for someone who is logged in, behind `RecentLoginPolicy.Require`.
- Refusing requests from other sites: the server's `security.ts` does.
