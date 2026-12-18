# Upstream

`dev/platform/` is vendored from elternportal's generic dev platform (`github.com/triargos/elternportal`,
`dev/platform/`). `dev/stack.ts` is this app's own and is not part of the copy.

- **Commit**: `78d3b73586e372b36c12afa12ebf40746f640415`, "feat(dev): HTTPS per worktree through a machine-wide Caddy
  proxy (#1474)", which follows "refactor(dev): a generic dev platform and this repo's stack (#1472)".
- **Files taken, unchanged**: `app.ts`, `cli.ts`, `commands.ts`, `container.ts`, `database.ts`, `describe.ts`,
  `docker.ts`, `env.ts`, `host-port.ts`, `passthrough.ts`, `postgres.ts`, `proxy.ts`, `route.ts`, `stage.ts`.
- **Left out**, because this app has no use for them and no file that stays imports them: `bucket.ts`,
  `object-storage.ts`, `redis.ts`, `references.ts`, `secrets.ts`, `traces.ts`, `traces-maple.ts`, `placeholders.ts`.
- **Local edits**: none.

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
