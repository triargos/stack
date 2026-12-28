# 0012 login
Status: adopted

## What it is
`server/:login` logs people in with an emailed code. `web/:login-page` adds the dialog that asks for it, a `/login` page for the link in the email, and `/security`, where a person turns on two-factor authentication: an authenticator app, and eight recovery codes.

## A session is one login
- `CurrentUser.loggedInAt` is when the session began. Logging in again starts a new session and ends the browser's previous one, so there is no "renew", no second timestamp, and the cookie changes with every login.
- A change that needs a fresh login adds `RecentLoginMiddleware` to its endpoint and takes `RecentlyLoggedInUser` in its service. Only the middleware provides that, so an endpoint that forgets it does not compile.
- `Sessions` (`packages/modules`) is the only way to a session. It reads the request's cookies and sets the answer's by itself, so no caller sees a header. What changes the session needs `ResponseCookies`, which only a request to the API has: anywhere else it does not compile, instead of losing the cookie. Reading the session needs only the request.

## Every 401 means: log in, then ask again
- Without a session the API answers 401 `UnauthenticatedHttpError`; without a recent login, 401 `RecentLoginRequiredHttpError`, which names the person's address (RFC 9470).
- The web app has one rule for both, in its HTTP client: show the dialog, wait, send the same request again. A page does not know about logins, nothing typed is lost, and there are no redirects to come back from.

## Who may log in is one rule
- `LoginPolicy` (`packages/domain`) has two parts, `LOGIN_EMAIL_DOMAINS` and `REGISTRATION`. `UserService.findOrRegisterUser` applies it and is the one way to a user, so a new login method obeys it without knowing it.
- It holds at every login, not only the first: who leaves the list of domains gets in no more, and their session ends within a week.
- A refused domain is told on the page: that reveals a setting. A missing account, while registration is closed, is told only by email: the page's answer reveals nothing.
- Neither setting has a default. The first user of a closed app logs in before it is closed.

## A login attempt has one state
- The `login` cookie ties the attempt to the browser; the code goes to the mailbox. A code alone works nowhere, so the link in the email needs no secret of its own: in another browser it shows the code to type.
- Who has two-factor authentication gets `TwoFactorCodeRequiredHttpError`, and the browser sends the same code again with a `twoFactorCode`. There is no half-logged-in state to store.
- A try is taken before the codes are compared, so parallel guesses count: five per attempt, five open attempts per address, five second codes per person in 15 minutes.

## Better Auth is a backend
- Only `better-auth-sessions.ts` imports it. No route of its own is served: `/api/auth/*` does not exist.
- We keep it, although the login itself needs little of it, for what comes later: OAuth providers to log in with, and being an OAuth provider ourselves (0007).
- Its `user` and `session` tables are ordinary tables in `packages/db`, with the column names it expects. This differs from 0009: one migration tool, and foreign keys to `user`.

## Blocks and migrations
drizzle-kit wants one first migration per folder. The db package ships an empty one, `start`, and each block's first migration follows it on its own branch, so blocks can be added in any order.

## How it is checked
- `apps/server/test/login.test.ts`: the whole API on PostgreSQL, over HTTPS in one process, with several browsers and parallel guesses.
- `packages/modules/test/authenticator-codes.test.ts`: RFC 6238's vectors.
- `apps/web/test/login-dialog.test.ts`: requests wait for the login and are sent again.
- `pnpm verify`: a login, two-factor authentication and a recovery code in Chromium.

## What it costs
- Someone can use up an address's five open attempts, which blocks its email login for up to 15 minutes.
- Everyone logs in again once a week: a session does not get longer by being used.
- If a different person logs in through the dialog, the page still holds what the previous one loaded until it asks again. Logging out reloads the app.
