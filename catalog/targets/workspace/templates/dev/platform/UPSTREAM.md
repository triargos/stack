# Upstream

`dev/platform/` is vendored from elternportal's generic dev platform (`github.com/triargos/elternportal`,
`dev/platform/`). `dev/stack.ts` is this app's own and is not part of the copy.

- **Commit**: `78d3b73586e372b36c12afa12ebf40746f640415`, "feat(dev): HTTPS per worktree through a machine-wide Caddy
  proxy (#1474)", which follows "refactor(dev): a generic dev platform and this repo's stack (#1472)".
- **Files taken**: `app.ts`, `cli.ts`, `commands.ts`, `container.ts`, `database.ts`, `describe.ts`, `docker.ts`,
  `env.ts`, `host-port.ts`, `passthrough.ts`, `postgres.ts`, `proxy.ts`, `route.ts`, `stage.ts`.
- **Left out**, because this app has no use for them and no file that stays imports them: `bucket.ts`,
  `object-storage.ts`, `redis.ts`, `references.ts`, `secrets.ts`, `traces.ts`, `traces-maple.ts`, `placeholders.ts`.
- **Local edits**: two fixes; both belong upstream.
  - `proxy.ts` exports `proxyFolders`, and `cli.ts` creates them before the proxy stack deploys. Why: Docker creates a
    missing bind-mount folder as root; on Linux Caddy runs as the user and failed with "mkdir /data/caddy: permission
    denied". Upstream's cloud sessions run as root, so it never showed there.
  - `stage.ts`: `attached` takes `forward`, which sends the child's stdout and stderr through this process instead of
    letting it inherit them. `cli.ts`: the proxy stack's `alchemy deploy` runs with `forward: true`.
  - Why: Alchemy's CLI ends its stdout and stderr as it exits (`exitingTeardown`, alchemy 2.0.0-beta.88). When
    `pnpm dev`'s stdout is a socket, which is what a Node parent's `stdio: 'pipe'` gives it (an agent's shell tool, a
    test harness), ending it shuts the socket for every process that shares it. `alchemy dev`, started next on the
    same stdout, then died of EPIPE and `pnpm dev` exited 0 (141 in a shell) without starting the stage. A terminal or
    a file as stdout never showed it.

Lint and format skip this folder (`vite.config.ts`). The typecheck covers it with `dev/tsconfig.json`, which compiles
it as elternportal does: without `noUncheckedIndexedAccess` and without Effect diagnostics.

## The shared proxy

The HTTPS proxy is one per machine, shared with every other checkout that runs this platform, elternportal included:
the stack `dev-proxy`, its state and CA in `~/.local/state/dev-proxy/`, the container `dev-proxy`, and one route file per
stage in `routes/`. Whoever deploys it first creates it; everyone else finds it as declared and changes nothing. That
holds only while `proxy.ts` and the route file format (`site` in `route.ts`) stay the same as upstream's. Change either
only by taking upstream's change.

## Updating

```sh
git -C ~/code/elternportal diff 78d3b73586e372b36c12afa12ebf40746f640415 origin/main -- dev/platform
```

Take the changes to the files above, then record the new commit here. Upstream's next commit (#1478) moves
PostgreSQL into a machine-wide services stack whose stack file also starts SeaweedFS and Maple; taking it means taking
those, or editing `services-stack.ts`.
