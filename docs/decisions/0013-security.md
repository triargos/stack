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
- **Known secrets**: `.env.example` has none. Those of `pnpm dev` are a hash of the setting's name, and production has no default.

## What it does not do
- There is no audit log, no list of a person's sessions, and no check of dependencies for known vulnerabilities.
- Nobody outside has reviewed it.

## How it is checked
`apps/server/test/security.test.ts`, and `pnpm verify` in Chromium, where a violation of the Content-Security-Policy fails the run.
