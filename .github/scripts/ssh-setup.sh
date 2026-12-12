#!/usr/bin/env bash
# Brings up the WireGuard tunnel to the server on a GitHub-hosted runner and sets up the SSH key (deploy.yml).
# DEPLOY_HOST is the server's address inside the tunnel, the only one routed through it.
set -euo pipefail
: "${DEPLOY_HOST:?}" "${DEPLOY_SSH_KEY:?}" "${WG_CI_KEY:?}" "${WG_ENDPOINT:?}" "${WG_CI_ADDRESS:?}" "${WG_SERVER_PUB:?}"
command -v wg-quick >/dev/null || { sudo apt-get update -qq >/dev/null; sudo apt-get install -y -qq wireguard-tools >/dev/null; }
umask 077
{
  printf '[Interface]\nPrivateKey = %s\nAddress = %s/32\n\n' "$WG_CI_KEY" "$WG_CI_ADDRESS"
  printf '[Peer]\nPublicKey = %s\nEndpoint = %s\nAllowedIPs = %s/32\nPersistentKeepalive = 25\n' "$WG_SERVER_PUB" "$WG_ENDPOINT" "$DEPLOY_HOST"
} | sudo tee /etc/wireguard/wg0.conf >/dev/null
sudo wg-quick up wg0 >/dev/null 2>&1
up=
for i in 1 2 3 4 5 6 7 8 9 10; do
  if ping -c1 -W2 "$DEPLOY_HOST" >/dev/null 2>&1; then up=1; break; fi
  sleep 2
done
if [ -z "$up" ]; then echo "::error::WireGuard tunnel not reachable" >&2; exit 1; fi
mkdir -p ~/.ssh
printf '%s\n' "$DEPLOY_SSH_KEY" > ~/.ssh/id_ed25519
ssh-keyscan -H "$DEPLOY_HOST" >> ~/.ssh/known_hosts 2>/dev/null
echo "tunnel up, key ready"
