// The machine's HTTPS proxy: one Caddy on 443 that every worktree's stage shares. This stack owns only the container and
// its certificate authority; each stage owns its routes (`route.ts`), one file each in `routesDir`. `pnpm dev` deploys
// this stack before the stage (`cli.ts`), with its state in `proxyHome`, outside every worktree.
import * as Docker from '@alchemy.run/docker';
import * as Alchemy from 'alchemy';
import * as Effect from 'effect/Effect';

import { library } from './container.ts';
import { dockerProviders } from './docker.ts';
import * as os from 'node:os';

export const proxyHome = `${os.homedir()}/.local/state/dev-proxy`;
// The proxy stack's own `.alchemy/` (`ALCHEMY_DIR`).
export const proxyState = `${proxyHome}/.alchemy`;
// Held while one `pnpm dev` deploys or removes the proxy: two worktrees would write the same state.
export const proxyLock = `${proxyHome}/deploy.pid`;
export const routesDir = `${proxyHome}/routes`;
const dataDir = `${proxyHome}/data`;
const configDir = `${proxyHome}/config`;
// Created by `pnpm dev` before the container (`cli.ts`): Docker would create a missing bind-mount folder as root, and
// on Linux Caddy runs as this user and could not write there.
export const proxyFolders = [routesDir, dataDir, configDir] as const;
// Caddy's local CA: written when Caddy starts, kept in `dataDir` across recreated containers.
export const rootCa = `${dataDir}/caddy/pki/authorities/local/root.crt`;

const container = 'dev-proxy';
// Inside the container, never mounted: the shell writes it from `CADDYFILE` at every start.
const caddyfile = '/tmp/Caddyfile';

// Native Linux Docker cannot reach the host's loopback from a bridge network, where the apps listen: there the proxy
// shares the host's network. Docker Desktop and OrbStack forward `host.docker.internal` to the host's loopback.
const hostNetwork = process.platform === 'linux';
export const upstreamHost = hostNetwork ? '127.0.0.1' : 'host.docker.internal';

// `default_bind` only on the host's network: inside a bridge, Docker's port forward arrives on the container's own
// interface. The admin socket stays inside the container; `caddy reload` finds it in this file.
const config = [
  '{',
  '\tlocal_certs',
  '\tskip_install_trust',
  '\tauto_https disable_redirects',
  '\tadmin unix//tmp/caddy-admin.sock',
  ...(hostNetwork ? ['\tdefault_bind 127.0.0.1 [::1]'] : []),
  '}',
  'import /routes/*.caddy',
  '',
].join('\n');

// What a route runs after it changed its file: Caddy reads every route file again.
export const reloadCommand = [
  'docker',
  'exec',
  container,
  'caddy',
  'reload',
  '--config',
  caddyfile,
  '--adapter',
  'caddyfile',
] as const;

export default Alchemy.Stack(
  'dev-proxy',
  { providers: dockerProviders, state: Alchemy.localState() },
  Effect.asVoid(
    Docker.Container('Caddy', {
      name: container,
      image: library('caddy:2.10'),
      environment: { CADDYFILE: config },
      command: [
        'sh',
        '-c',
        `printf '%s' "$CADDYFILE" > ${caddyfile} && exec caddy run --config ${caddyfile} --adapter caddyfile`,
      ],
      volumes: [
        { hostPath: routesDir, containerPath: '/routes', readOnly: true },
        { hostPath: dataDir, containerPath: '/data' },
        { hostPath: configDir, containerPath: '/config' },
      ],
      ...(hostNetwork
        ? // Caddy's files on the host then belong to the user who reads `rootCa`; the binary may bind 443 unprivileged.
          { networkMode: 'host', user: `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}` }
        : {
            ports: [
              { external: '127.0.0.1:443', internal: 443 },
              // Node resolves `*.localhost` to `::1` first.
              { external: '[::1]:443', internal: 443 },
            ],
          }),
      // Healthy once the CA exists: `pnpm dev` hands `rootCa` to the stage as it starts.
      healthcheck: {
        cmd: ['CMD', 'test', '-f', '/data/caddy/pki/authorities/local/root.crt'],
        interval: '1 second',
        startPeriod: '30 seconds',
        startInterval: '250 millis',
        retries: 30,
      },
      // No restart policy: every `pnpm dev` deploys this stack, which starts it (`docker.ts`).
      start: true,
    }),
  ),
);
