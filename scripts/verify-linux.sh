#!/bin/sh
# `pnpm verify` on Linux as a non-root user (uid 1001, in group docker), as CI runs it: in a privileged Ubuntu 24.04
# container with its own dockerd, on the committed HEAD. Removes the container afterwards.
set -eu
container=stack-verify-linux-$$
node_arch=$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/')
trap 'docker rm --force --volumes "$container" >/dev/null' EXIT

docker run --detach --privileged --name "$container" ubuntu:24.04 sleep infinity >/dev/null
docker exec "$container" sh -euc "
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends docker.io docker-compose-v2 git curl ca-certificates xz-utils libatomic1 >/dev/null
  curl -fsSL https://nodejs.org/dist/v26.15.1/node-v26.15.1-linux-$node_arch.tar.xz | tar -xJ -C /usr/local --strip-components=1
  npm install -g --silent pnpm@12.9.1
  npx --yes playwright@1.63.0 install-deps chromium >/dev/null
  useradd -m -u 1001 -G docker runner
  nohup dockerd --storage-driver=vfs >/var/log/dockerd.log 2>&1 &
  until docker info >/dev/null 2>&1; do sleep 1; done
"
git archive --format=tar --prefix=stack/ HEAD | docker exec -i "$container" sh -c 'tar -x -C /home/runner && chown -R runner:runner /home/runner/stack'
docker exec --user runner --workdir /home/runner/stack --env HOME=/home/runner "$container" sh -euc '
  pnpm install --frozen-lockfile --reporter=silent
  pnpm exec playwright install chromium
  pnpm lint && pnpm format:check && pnpm typecheck
  pnpm verify
'
