# AuthKit

Parts to build this app's login from. It is a starting point: change the code as you like.

|                | What it is                            | Declare (`packages/contract`) | Implement (`packages/modules`) |
| -------------- | ------------------------------------- | ----------------------------- | ------------------------------ |
| `AuthMethod`   | one way to prove who you are          | `.make`                       | `.layer`                       |
| `AuthPolicy`   | one rule about who gets in            | `.make`                       | `.layer`                       |
| `AuthFlow`     | the app's login: methods and policies | `.Service`                    | `.layer`                       |
| `AuthSessions` | who is logged in now                  | `.Service`                    | `.layer`                       |

`examples/` has each of them, compiled and tested: email code, Linear, authenticator app, text message, policies, sessions, and how they connect (`login-service.ts`). Copy from there.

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
export const LoginServiceLayer = AuthFlow.layer(LoginService, {
  onSuccess: Effect.fnUntraced(function* (login) {
    const { id: userId } = yield* UserService.use((users) => users.findOrCreate(login.email))
    yield* SessionService.use((sessions) => sessions.create({ userId, login }))
  }),
})
```

4. Add `AuthFlow.layerHttpApi(LoginService, Api)` to the server's `Controllers`, with the layers of the flow, its methods and policies, and storage: Effect's `Persistence` for started logins and `RateLimiter` for counted tries, its store in `HashedRateLimiterStoreLayer` because keys hold email addresses, and a `SessionStore`. `UserService` is the app's own. One that is missing is a type error with its name, such as `PolicyLayer<"AllowedDomain">`.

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

## A policy

```ts
export const TwoFactorPolicyLayer = AuthPolicy.layer(
  TwoFactorPolicy,
  Effect.fnUntraced(function* (login) {
    const twoFactor = yield* TwoFactorService
    const isMissing = !login.has(TwoFactorLogin) && (yield* twoFactor.isEnabled(login.email))

    return yield* isMissing ? TwoFactorRequiredError.make({}) : Effect.void
  }),
)
```

It gets the login so far. When it refuses, its error goes to the browser and the login stays open for another method.

## Protect an endpoint

```ts
export class AccountApi extends HttpApiGroup.make("account")
  .add(
    HttpApiEndpoint.get("me", "/me", { success: Me }),
    HttpApiEndpoint.post("deleteAccount", "/me/delete").middleware(RecentLoginPolicy.Require),
  )
  .middleware(SessionService.RequireLogin) {}
```

`RequireLogin` gives the handler `CurrentUser`, which is your type, and `CurrentLogin`. `Require` checks any policy against the login of the session.

## In the browser

`AuthFlow.layerHttpApiClient(LoginService)` gives `login.Email.start({ email })` and `login.Email.confirm({ code })`, with every error typed. In `effect/ui`, use the endpoints as any other: `group: "Login.Email", endpoint: "confirm"`. For RPC there are `layerRpc` and `layerRpcClient`.

| Error               | Status | Show                                   |
| ------------------- | ------ | -------------------------------------- |
| `NotLoggedInError`  | 401    | the login, then send the request again |
| `LoginExpiredError` | 410    | start again                            |
| `TooManyTriesError` | 429    | `retryAfter`                           |

Every error has a `message` that a page can show.

A 401 always means "log in, then ask again". So no error within a login may be one: give yours a 403 or 422.

## Limits

They are in `src/limits.ts`, always on: 30 starts per network and 5 confirms per started login in 15 minutes, and 20 second factors per person a day. Right codes count too, because a try is counted before the code is looked at.

## Test it

`test/app.ts` has a whole app in memory, with browsers that keep their cookies: copy from there. Keep its `https://` URL: the cookies are `Secure`, and over `http://` the test's browser drops them, which looks like a `LoginExpiredError`.

## What it leaves to the app

- Turning on an authenticator app or registering a passkey: ordinary endpoints for someone who is logged in, behind `RecentLoginPolicy.Require`.
- Refusing requests from other sites: the server's `security.ts` does.
