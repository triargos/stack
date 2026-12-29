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
- **A forgotten login**: without the `auth-kit` block, only `pnpm dev` has a user. Deployed, the API refuses everyone.

## The login blocks
- **A stolen database**: the secrets of authenticator apps are encrypted with AES-256-GCM (`EncryptionService`), with a key the database never sees. A started login, with its code, is encrypted with a key that only the cookie of its browser has. Recovery codes have 80 random bits and are stored as hashes. A session's cookie is signed, so its row alone opens nothing.
- **A stolen cookie**: `__Host-` cookies, which no other subdomain can set; a session ends a week after its login; a sensitive change needs a login within ten minutes.
- **Guessing**: five tries per login and twenty second codes per person a day, counted before the comparison.
- **Flooding mailboxes**: five emails per address and thirty started logins per network in 15 minutes.
- **Silent takeover**: turning two-factor authentication on or off sends an email.
- **A logout that did not work**: it fails, and does not answer that it worked. Better Auth's own `signOut` hides a session it could not delete.
- **Known secrets**: `.env.example` has none. Those of `pnpm dev` are a hash of the setting's name, and production has no default.

## What it does not do
- An encrypted text is not bound to its row. That would only stop someone who can write to the database, and they can delete a two-factor row or change an email address anyway.
- A new encryption key encrypts what is written from then on; nothing rewrites older rows, so the old key stays in the list.
- Someone can use up an address's five emails, which blocks its email login for up to 15 minutes.
- Behind a CDN, the login limit counts per address of the CDN, unless `security.ts` learns its networks.
- There is no audit log, no list of a person's sessions, and no check of dependencies for known vulnerabilities.
- Nobody outside has reviewed it.

## Quantum computers
A large one would break the public-key half of cryptography: key exchange and signatures. The app has none of it yet.

| Used for | Algorithm | Against a quantum computer |
| --- | --- | --- |
| secrets in the database | AES-256-GCM | holds: NIST's highest category |
| session cookies | HMAC-SHA-256 | holds |
| recovery codes | SHA-256 of 80 random bits | the weakest: about 2^40 steps per code, after stealing the database, for a second factor only |
| authenticator apps | HMAC-SHA-1, which every app speaks | holds: 160-bit secret |
| TLS from Node 26 | X25519MLKEM768 by default | holds when the other side speaks it too |

- ML-KEM in `EncryptionService` would add nothing: it lets two sides agree on a key, and here the same server encrypts and decrypts.
- TLS to the browser is the proxy's: enable X25519MLKEM768 there. TLS to PostgreSQL depends on `DATABASE_URL`.
- An OAuth provider will sign tokens. `Signature.mlDsa65` in `effect/crypto` is there for that, once clients accept it.
- Encrypted texts carry no version. Another algorithm later gets a prefix with a dot, which Base64 never has.

## How it is checked
`apps/server/test/{security,login}.test.ts`, `packages/modules/test/{aes-encryption-service,user-service,email-service-layer}.test.ts`, and `pnpm verify` in Chromium, where a violation of the Content-Security-Policy fails the run.
