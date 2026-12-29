# 0012 login
Status: adopted. Built on AuthKit (0014) since 2026-12-29.

## Three blocks
| Block | Adds |
| --- | --- |
| `server/:auth-kit` | the kit, `SessionService`, `UserService`, who may log in |
| `server/:two-factor` | `TwoFactorLogin`, `TwoFactorPolicy`, the `TwoFactorService` port, and an authenticator app with recovery codes behind it |
| `server/:login` | `EmailLogin`, and `LoginService`, which puts it all together |

`web/:login-page` adds the dialog that asks for a login, a `/login` page for the link in the email, and `/security`, where a person turns on two-factor authentication.

A login of your own starts from the first, or the first two. The `login` block is what that looks like when it is done.

## Who may log in
- `LOGIN_EMAIL_DOMAINS` and `REGISTRATION` are two policies in `auth-kit`, so every login method obeys them without knowing them. Neither setting has a default.
- They hold at every login: who leaves the list of domains gets in no more, and their session ends within a week.
- A refused domain is told before an email is sent: that reveals a setting. A missing account, while registration is closed, is told only to who has typed the code from its mailbox.
- The first user of a closed app logs in before it is closed.

## Every 401 means: log in, then ask again
- Without a session the API answers `NotLoggedInError`; without a recent login, `LoginNotRecentHttpError`, which names the person's address (RFC 9470).
- The web app has one rule for both, in its HTTP client: show the dialog, wait, send the same request again. A page does not know about logins, nothing typed is lost, and there are no redirects to come back from.
- Logging in again starts a new session and ends the browser's previous one, so there is no "renew".

## Two-factor authentication
- A login asks its port two things: is it on for this person, and is this code good. Another way to check codes is another layer.
- Turning it on and off is not part of a login. It is `AuthenticatorService`, with ordinary endpoints for someone who logged in within ten minutes. Turning it on ends the person's other sessions; both send an email.
- An authenticator code works once, and so does a recovery code. Both are the same method, `TwoFactorLogin`.
- A text message or a passkey would be a method of its own: they send or ask something first, which this port does not know.

## Blocks and migrations
drizzle-kit wants one first migration per folder. The db package ships an empty one, `start`, and each block's first migration follows it on its own branch, so blocks can be added in any order. The one of `two-factor` also follows the one of `auth-kit`, whose `user` table it refers to.

## How it is checked
- `apps/server/test/login.test.ts`: the whole API on PostgreSQL, over HTTPS in one process, with several browsers and parallel guesses.
- `packages/modules/test/authenticator-codes.test.ts`: RFC 6238's vectors.
- `apps/web/test/login-dialog.test.ts`: requests wait for the login and are sent again.
- `pnpm verify`: a login, two-factor authentication and a recovery code in Chromium.

## What it costs
- Someone can use up an address's five emails, which blocks its email login for up to 15 minutes.
- Everyone logs in again once a week: a session does not get longer by being used.
- If a different person logs in through the dialog, the page still holds what the previous one loaded until it asks again. Logging out reloads the app.
