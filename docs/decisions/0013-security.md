# 0013 security
Status: adopted

What an app has from its first day, so that nobody has to remember it. Each line names the attack.

## Every server (`apps/server/src/security.ts`)
- **Requests from other sites** (CSRF): anything but GET, HEAD and OPTIONS needs `Sec-Fetch-Site` to be the app's own origin. `SameSite` cookies are not enough: a sibling subdomain counts as the same site. A request without that header is no current browser's and passes, so webhooks work. This needs GET to change nothing.
- **Injected scripts and framing**: a Content-Security-Policy that runs only the app's own scripts and lets nobody frame it. It is strict about scripts and allows inline styles, which effect/ui uses. An app that loads something from elsewhere, such as a font or an analytics script, names it there.
- **Downgrades**: HSTS and `nosniff`.
- **Cached answers**: `no-store`, unless an answer says otherwise.
- **Large bodies**: 1 MiB.
- **A faked client address**: `X-Forwarded-For` counts only from a proxy on the server's private network.
- **A forgotten login**: without the `login` block, only `pnpm dev` has a user. Deployed, the API refuses everyone.

## The login block
- **A stolen database**: the secrets of authenticator apps and the open login codes are encrypted with AES-256-GCM (`Encryption`), bound to their row, with a key the database never sees. Recovery codes have 80 random bits and are stored as hashes. A session's cookie is signed, so its row alone opens nothing.
- **A stolen cookie**: `__Host-` cookies, which no other subdomain can set; a session ends a week after its login; a sensitive change needs a login within ten minutes.
- **Guessing**: five tries per code, counted before the comparison.
- **Flooding mailboxes**: five open codes per address, thirty login emails per network in 15 minutes.
- **Silent takeover**: turning two-factor authentication on or off sends an email.
- **Known secrets**: `.env.example` has none. `pnpm dev` derives them from a password that only this machine has.

## What it does not do
- The rate limit counts in memory: with several servers each has its own. `RateLimiter.layerStoreRedis` is a drop-in.
- A new encryption key encrypts what is written from then on; nothing rewrites older rows, so the old key stays in the list.
- Someone can use up an address's five open codes, which blocks its email login for up to 15 minutes.
- Behind a CDN, the login limit counts per address of the CDN, unless `security.ts` learns its networks.
- There is no audit log, no list of a person's sessions, and no check of dependencies for known vulnerabilities.
- Nobody outside has reviewed it.

## How it is checked
`apps/server/test/{security,login}.test.ts`, `packages/modules/test/{encryption,user-service}.test.ts`, and `pnpm verify` in Chromium, where a violation of the Content-Security-Policy fails the run.
